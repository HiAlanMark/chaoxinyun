// Phone identities and ephemeral verification for the 超信云 distribution.
// Both use the existing external identity and auth-flow tables, without
// adding plaintext phone numbers or OTPs to the user model.
package model

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

const (
	PhoneProvider             = "cxy_phone"
	PhonePasswordChangeIntent = "password_change"
	smsPurpose                = "cxy_sms_otp"
	passwordPurpose           = "cxy_phone_password"
	smsLifetime               = 5 * time.Minute
	phoneAttempts             = 5
)

var (
	ErrPhoneLimited  = errors.New("phone authentication is rate limited")
	ErrPhoneCode     = errors.New("invalid or expired phone code")
	ErrPhoneIdentity = errors.New("phone identity unavailable")
	phonePattern     = regexp.MustCompile(`^1[3-9][0-9]{9}$`)
	codePattern      = regexp.MustCompile(`^[0-9]{6}$`)
	phoneRequestLock sync.Mutex
)

func NormalizePhone(value string) string {
	phone := strings.TrimPrefix(strings.TrimSpace(value), "+86")
	if !phonePattern.MatchString(phone) {
		return ""
	}
	return phone
}

func phoneSubject(phone string) string {
	return common.GenerateHMAC("cxy-phone-v1:+86" + phone)
}

// Reading a binding must never fall back to an existing username, email, or
// display name. A caller controls only the phone field, never a user ID.
func phoneOwner(tx *gorm.DB, subject string) (*User, error) {
	var claim ExternalIdentityClaim
	if err := tx.Where("provider = ? AND subject = ?", PhoneProvider, subject).Limit(1).Find(&claim).Error; err != nil {
		return nil, err
	}
	if claim.UserId <= 0 {
		return nil, nil
	}
	var user User
	if err := tx.First(&user, claim.UserId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrPhoneIdentity
		}
		return nil, err
	}
	return &user, nil
}
func HasPhone(id int) (bool, error) {
	var count int64
	err := DB.Model(&ExternalIdentityClaim{}).Where("provider = ? AND user_id = ?", PhoneProvider, id).Count(&count).Error
	return count > 0, err
}

type phoneProof struct {
	MAC      string `json:"mac"`
	Attempts int    `json:"attempts"`
	Version  int64  `json:"version"`
	Session  string `json:"session"`
}

func codeMAC(token, subject, intent, code string) string {
	return common.GenerateHMAC("cxy-otp-v1:" + token + ":" + subject + ":" + intent + ":" + code)
}

// In multi-process deployments serialize verification reservations on the
// existing singleton setup record. All budget reads and writes share the same
// transaction. This also covers different phones competing for a shared cap.
func lockPhoneBudget(tx *gorm.DB) error {
	if !common.ClusterMode() {
		return nil
	}
	return lockForUpdate(tx).Select("id").First(&Setup{}).Error
}

func checkPhoneBudget(tx *gorm.DB, purpose, subject, source string, now time.Time) error {
	type budget struct {
		field, value string
		span         time.Duration
		max          int
	}
	limits := []budget{{"session_id", subject, 10 * time.Minute, 8}, {"provider", source, 10 * time.Minute, 50}}
	life := 10 * time.Minute
	if purpose == smsPurpose {
		life = smsLifetime
		daily := common.GetEnvOrDefault("CXY_SMS_DAILY_LIMIT", 500)
		if daily < 1 {
			return ErrPhoneLimited
		}
		limits = []budget{
			{"session_id", subject, time.Minute, 1},
			{"session_id", subject, time.Hour, 5},
			{"session_id", subject, 24 * time.Hour, 10},
			{"provider", source, 10 * time.Minute, 10},
			{"provider", source, time.Hour, 40},
			{"", "", 24 * time.Hour, daily},
		}
	}
	for _, b := range limits {
		var count int64
		q := tx.Model(&AuthFlow{}).Where("purpose = ? AND expires_at > ?", purpose, now.Add(life-b.span))
		if b.field != "" {
			q = q.Where(map[string]any{b.field: b.value})
		}
		if err := q.Count(&count).Error; err != nil {
			return err
		}
		if count >= int64(b.max) {
			return ErrPhoneLimited
		}
	}
	return nil
}

// A challenge is bound to a purpose, a phone digest, the account version,
// and (for account changes) the authenticated session. The unpredictable browser
// token is stored only as an HMAC by the existing AuthFlow machinery.
func NewPhoneChallenge(phone, intent, ip string, identity AuthSessionIdentity) (string, string, error) {
	if !phonePattern.MatchString(phone) || (intent != "login" && intent != "register" && intent != "bind" && intent != PhonePasswordChangeIntent) {
		return "", "", ErrPhoneCode
	}
	number, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", "", err
	}
	code := fmt.Sprintf("%06d", number)
	subject, source := phoneSubject(phone), common.GenerateHMAC("cxy-phone-ip:"+ip)
	phoneRequestLock.Lock()
	defer phoneRequestLock.Unlock()
	now := time.Now()
	var token string
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := lockPhoneBudget(tx); err != nil {
			return err
		}
		// Claim first to serialize the SQLite write transaction too.
		slot := fmt.Sprintf("%s:%d", subject, now.Unix()/60)
		if err := ClaimExternalAuthAssertionWithTx(tx, "cxy_sms_dispatch", slot, now.Add(time.Minute)); err != nil {
			if errors.Is(err, ErrAuthFlowConsumed) {
				return ErrPhoneLimited
			}
			return err
		}
		if err := checkPhoneBudget(tx, smsPurpose, subject, source, now); err != nil {
			return err
		}
		state := phoneProof{}
		uid := 0
		if intent == "bind" || intent == PhonePasswordChangeIntent {
			if _, pat := ParseAccessTokenSessionID(identity.SessionID); pat {
				return ErrUserSessionInactive
			}
			if err := ValidateAuthSessionWithTx(tx, identity); err != nil {
				return err
			}
			uid = identity.UserID
			if intent == PhonePasswordChangeIntent {
				if err := requireLinkedPhone(tx, subject, identity.UserID); err != nil {
					return err
				}
			}
			state.Session = common.GenerateHMAC("cxy-" + intent + ":" + identity.SessionID)
			state.Version = identity.UserAuthVersion
		} else if intent == "login" {
			owner, err := phoneOwner(tx, subject)
			if err != nil && !errors.Is(err, ErrPhoneIdentity) {
				return err
			}
			if owner != nil {
				uid = owner.Id
				state.Version = owner.AuthVersion
			}
		}
		// A resend replaces all prior codes for the same phone and purpose.
		if err := tx.Model(&AuthFlow{}).Where("purpose = ? AND session_id = ? AND intent = ? AND consumed_at IS NULL", smsPurpose, subject, intent).Update("consumed_at", now).Error; err != nil {
			return err
		}
		var flow *AuthFlow
		var createErr error
		token, flow, createErr = createAuthFlowWithTx(tx, AuthFlowCreate{Purpose: smsPurpose, Intent: intent, UserId: uid, SessionId: subject, Provider: source, ExpiresAt: now.Add(smsLifetime)})
		if createErr != nil {
			return createErr
		}
		// Salt and stretch the keyed digest so a short code cannot be tested
		// cheaply even if a backup and its associated key are both exposed.
		state.MAC, createErr = common.HashAccountPassword(codeMAC(token, subject, intent, code))
		if createErr != nil {
			return createErr
		}
		raw, err := common.Marshal(state)
		if err != nil {
			return err
		}
		return tx.Model(flow).Update("payload", string(raw)).Error
	})
	if err != nil {
		return "", "", err
	}
	return token, code, nil
}

func CancelPhoneChallenge(token string) {
	_, _ = ConsumeAuthFlow(token, AuthFlowMatch{Purpose: smsPurpose})
}

func consumePhoneCode(phone, intent, token, code string, identity AuthSessionIdentity) (*AuthFlow, *phoneProof, error) {
	if len(token) != 43 || !codePattern.MatchString(code) || !phonePattern.MatchString(phone) {
		return nil, nil, ErrPhoneCode
	}
	subject := phoneSubject(phone)
	match := AuthFlowMatch{Purpose: smsPurpose, Intent: intent, SessionId: subject}
	flow, err := GetAuthFlow(token, match)
	if err != nil {
		return nil, nil, ErrPhoneCode
	}
	var state phoneProof
	if common.UnmarshalJsonStr(flow.Payload, &state) != nil || state.Attempts >= phoneAttempts {
		return nil, nil, ErrPhoneCode
	}
	if (intent == "bind" || intent == PhonePasswordChangeIntent) && (identity.UserID != flow.UserId || identity.UserAuthVersion != state.Version || state.Session != common.GenerateHMAC("cxy-"+intent+":"+identity.SessionID)) {
		return nil, nil, ErrPhoneCode
	}
	// Reserve an attempt atomically before comparing; simultaneous guesses
	// cannot all test a code against the same version of the attempt counter.
	state.Attempts++
	updated, _ := common.Marshal(state)
	ok, err := UpdateAuthFlowPayload(token, match, flow.Payload, string(updated))
	if err != nil || !ok {
		return nil, nil, ErrPhoneCode
	}
	if !common.ValidatePasswordAndHash(codeMAC(token, subject, intent, code), state.MAC) {
		if state.Attempts >= phoneAttempts {
			CancelPhoneChallenge(token)
		}
		return nil, nil, ErrPhoneCode
	}
	flow, err = ConsumeAuthFlow(token, match)
	if err != nil {
		return nil, nil, ErrPhoneCode
	}
	return flow, &state, nil
}
func VerifyPhoneLogin(phone, token, code string) (*User, error) {
	flow, state, err := consumePhoneCode(phone, "login", token, code, AuthSessionIdentity{})
	if err != nil {
		return nil, err
	}
	user, err := phoneOwner(DB, phoneSubject(phone))
	if err != nil || user == nil || user.Status != common.UserStatusEnabled || user.Id != flow.UserId || user.AuthVersion != state.Version {
		return nil, ErrPhoneIdentity
	}
	return user, nil
}
func RegisterPhoneUser(phone, token, code, password, aff string) (*User, error) {
	if err := common.ValidateNewAccountPassword(password); err != nil {
		return nil, err
	}
	if _, _, err := consumePhoneCode(phone, "register", token, code, AuthSessionIdentity{}); err != nil {
		return nil, err
	}
	subject := phoneSubject(phone)
	var inviter int
	if aff != "" && len(aff) <= 32 {
		inviter, _ = GetUserIdByAffCode(aff)
	}
	random := make([]byte, 8)
	if _, err := rand.Read(random); err != nil {
		return nil, err
	}
	user := &User{
		Username: "cx_" + hex.EncodeToString(random), DisplayName: "用户" + phone[7:], Password: password,
		Role: common.RoleCommonUser, Status: common.UserStatusEnabled, InviterId: inviter,
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := user.InsertWithTx(tx, inviter); err != nil {
			return err
		}
		return ClaimExternalIdentityWithTx(tx, PhoneProvider, subject, user.Id)
	})
	if err != nil {
		return nil, err
	}
	user.FinishInsert(inviter)
	return GetUserById(user.Id, false)
}

// Generate the timing placeholder once. Unbound phones still perform a full
// password verification with the same account password policy.
var phoneDummyHash = sync.OnceValue(func() string {
	hash, _ := common.HashAccountPassword(common.GenerateHMAC("cxy-phone-timing-pad"))
	return hash
})

func VerifyPhonePassword(phone, password, ip string) (*User, error) {
	if !phonePattern.MatchString(phone) || password == "" || len(password) > 512 {
		return nil, ErrInvalidCredentials
	}
	subject, source := phoneSubject(phone), common.GenerateHMAC("cxy-phone-ip:"+ip)
	phoneRequestLock.Lock()
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := lockPhoneBudget(tx); err != nil {
			return err
		}
		now := time.Now()
		if err := checkPhoneBudget(tx, passwordPurpose, subject, source, now); err != nil {
			return err
		}
		_, entry, err := createAuthFlowWithTx(tx, AuthFlowCreate{Purpose: passwordPurpose, Provider: source, SessionId: subject, ExpiresAt: now.Add(10 * time.Minute)})
		if err != nil {
			return err
		}
		return tx.Model(entry).Update("consumed_at", now).Error
	})
	phoneRequestLock.Unlock()
	if err != nil {
		return nil, err
	}
	hash := phoneDummyHash()
	user, err := phoneOwner(DB, subject)
	if user != nil && user.Password != "" {
		hash = user.Password
	}
	valid := common.ValidatePasswordAndHash(password, hash)
	if err != nil || user == nil || !valid || user.Password == "" || user.Status != common.UserStatusEnabled {
		return nil, ErrInvalidCredentials
	}
	return user, nil
}

func BindPhone(identity AuthSessionIdentity, phone, token, code string) error {
	if _, _, err := consumePhoneCode(phone, "bind", token, code, identity); err != nil {
		return err
	}
	if err := DB.Transaction(func(tx *gorm.DB) error {
		if err := ValidateAuthSessionWithTx(tx, identity); err != nil {
			return err
		}
		// The verified new number replaces the previous binding atomically.
		// A taken number rolls the deletion back. Serialize concurrent changes.
		var current User
		if err := lockForUpdate(tx).Select("id", "auth_version").First(&current, identity.UserID).Error; err != nil {
			return err
		}
		if current.AuthVersion != identity.UserAuthVersion {
			return ErrUserSessionInactive
		}
		if err := ReleaseExternalIdentityWithTx(tx, PhoneProvider, identity.UserID); err != nil {
			return err
		}
		if err := ClaimExternalIdentityWithTx(tx, PhoneProvider, phoneSubject(phone), identity.UserID); err != nil {
			return err
		}
		_, err := IncrementUserAuthVersionWithTx(tx, identity.UserID)
		return err
	}); err != nil {
		return err
	}
	return PublishUserAuthCache(identity.UserID)
}

// A phone is the only primary sign-in identity. The old unbind endpoint
// must never leave an account inaccessible, even if a password is present.
func UnbindPhone(identity AuthSessionIdentity) error {
	if err := ValidateAuthSessionWithTx(DB, identity); err != nil {
		return err
	}
	return ErrLastLoginMethod
}

// requireLinkedPhone is called under the session's user lock at both dispatch
// and commit. Never look up another account or infer a binding from a username.
func requireLinkedPhone(tx *gorm.DB, subject string, userID int) error {
	var claim ExternalIdentityClaim
	result := lockForUpdate(tx).Where("provider = ? AND subject = ? AND user_id = ?", PhoneProvider, subject, userID).Limit(1).Find(&claim)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrPhoneIdentity
	}
	return nil
}

// ChangePasswordByPhone only replaces the current-password challenge. A login
// code or a number-change code cannot authorize this operation.
func ChangePasswordByPhone(identity AuthSessionIdentity, phone, token, code, password string, secondFactorVerified bool) error {
	if _, pat := ParseAccessTokenSessionID(identity.SessionID); pat {
		return ErrUserSessionInactive
	}
	if err := common.ValidateNewAccountPassword(password); err != nil {
		return err
	}
	if _, _, err := consumePhoneCode(phone, PhonePasswordChangeIntent, token, code, identity); err != nil {
		return err
	}
	update := &User{Id: identity.UserID, Password: password}
	return changeUserPassword(identity, update, false, func(tx *gorm.DB, current *User) error {
		if err := requireLinkedPhone(tx, phoneSubject(phone), current.Id); err != nil {
			return err
		}
		state, err := getUserVerificationState(tx, current.Id, false)
		if err != nil {
			return err
		}
		if (state.HasTwoFA || state.HasPasskey) && !secondFactorVerified {
			return ErrAccountPasswordState
		}
		return nil
	})
}
