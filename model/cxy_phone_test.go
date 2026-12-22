package model

import (
	"os"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// The phone suite owns these tables only in a dedicated, empty PostgreSQL database.
func TestCXYPhone(t *testing.T) {
	dsn := os.Getenv("CXY_TEST_PG_DSN")
	if dsn == "" {
		t.Skip("Use CXY_TEST_PG_DSN for isolated phone tests")
	}
	if !common.ValidPostgreSQLDSN(dsn) || dsn == os.Getenv("SQL_DSN") || dsn == os.Getenv("LOG_SQL_DSN") || dsn == os.Getenv("TEST_POSTGRES_DSN") {
		t.Fatal("Use a separate, empty PostgreSQL database for the phone suite")
	}
	driver := postgres.Open(dsn)
	db, err := gorm.Open(driver, &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	require.NoError(t, err)
	conn, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	versionQuery := "SELECT VERSION()"

	var version string
	require.NoError(t, conn.QueryRow(versionQuery).Scan(&version))
	t.Logf("Database version: %s", version)
	tables := []any{&User{}, &UserSession{}, &AuthFlow{}, &ExternalIdentityClaim{}, &Log{}, &Setup{}, &Token{}, &PasskeyCredential{}, &TwoFA{}}
	for _, table := range tables {
		require.False(t, db.Migrator().HasTable(table), "This test needs an empty, disposable database")
	}
	prev, prevLog := DB, LOG_DB
	dbType, logType := common.MainDatabaseType(), common.LogDatabaseType()
	crypto, session := common.CryptoSecret, common.SessionSecret
	redis, quota, allow := common.RedisEnabled, common.QuotaForNewUser, common.PasswordLoginEnabled
	t.Cleanup(func() {
		DB, LOG_DB = prev, prevLog
		common.SetDatabaseTypes(dbType, logType)
		initCol()
		common.CryptoSecret, common.SessionSecret = crypto, session
		common.RedisEnabled, common.QuotaForNewUser, common.PasswordLoginEnabled = redis, quota, allow
	})
	common.SetDatabaseTypes(common.DatabaseTypePostgreSQL, common.DatabaseTypePostgreSQL)
	initCol()
	t.Setenv("CXY_CLUSTER", "0")
	DB, LOG_DB = db, db
	common.CryptoSecret, common.SessionSecret = "isolated-test-phone-key", "isolated-test-session-secret"
	common.RedisEnabled, common.QuotaForNewUser, common.PasswordLoginEnabled = false, 0, true
	t.Setenv("CXY_SMS_DAILY_LIMIT", "500")
	t.Setenv("ACCOUNT_PASSWORD_HASH_ALGORITHM", "argon2id")
	t.Cleanup(func() {
		for _, table := range tables {
			require.NoError(t, db.Migrator().DropTable(table))
		}
	})
	for range 2 {
		require.NoError(t, db.AutoMigrate(tables...))
	}
	const pass = "test-only-Password-2026"
	require.NoError(t, db.Create(&Setup{Version: "test", InitializedAt: time.Now().Unix()}).Error)
	t.Run("token_filters_and_paging", testConsoleKeys)
	t.Run("cluster_budget_lock", testClusterBudget)
	const first = "13900000001"
	const ip = "192.0.2.1"
	anonymous := AuthSessionIdentity{}
	issue := func(t *testing.T, phone, intent, ip string) (string, string) {
		t.Helper()
		token, code, err := NewPhoneChallenge(phone, intent, ip, anonymous)
		require.NoError(t, err)
		require.Len(t, token, 43)
		require.Regexp(t, "^[0-9]{6}$", code)
		return token, code
	}
	seed := func(t *testing.T, phone string) *User {
		t.Helper()
		u := &User{Username: "fixture_" + phone[7:], Password: pass, Status: common.UserStatusEnabled}
		require.NoError(t, u.InsertWithTx(db, 0))
		require.NoError(t, ClaimExternalIdentityWithTx(db, PhoneProvider, phoneSubject(phone), u.Id))
		return u
	}
	t.Run("register_and_verify_password", func(t *testing.T) {
		assert.Equal(t, first, NormalizePhone("+86"+first))
		assert.Empty(t, NormalizePhone("10086"))
		token, code := issue(t, first, "register", ip)
		_, _, err := NewPhoneChallenge(first, "login", "192.0.2.2", anonymous)
		assert.ErrorIs(t, err, ErrPhoneLimited)
		_, err = VerifyPhoneLogin(first, token, code)
		assert.ErrorIs(t, err, ErrPhoneCode)
		_, err = RegisterPhoneUser("13900000002", token, code, pass, "")
		assert.ErrorIs(t, err, ErrPhoneCode)
		_, err = RegisterPhoneUser(first, token, code, "short", "")
		assert.ErrorIs(t, err, common.ErrAccountPasswordLength)
		user, err := RegisterPhoneUser(first, token, code, pass, "")
		require.NoError(t, err)
		assert.NotContains(t, user.Username, first)
		assert.Equal(t, common.RoleCommonUser, user.Role)
		_, err = RegisterPhoneUser(first, token, code, pass, "")
		assert.ErrorIs(t, err, ErrPhoneCode)
		_, err = VerifyPhonePassword(first, "incorrect", ip)
		assert.ErrorIs(t, err, ErrInvalidCredentials)
		got, err := VerifyPhonePassword(first, pass, ip)
		require.NoError(t, err)
		assert.Equal(t, user.Id, got.Id)
	})
	t.Run("duplicate_registration_rolls_back", func(t *testing.T) {
		const phone = "13900000002"
		owner := seed(t, phone)
		token, code := issue(t, phone, "register", ip)
		var before, after int64
		require.NoError(t, db.Model(&User{}).Count(&before).Error)
		_, err := RegisterPhoneUser(phone, token, code, "different-password", "")
		assert.ErrorIs(t, err, ErrExternalIdentityAlreadyClaimed)
		require.NoError(t, db.Model(&User{}).Count(&after).Error)
		assert.Equal(t, before, after)
		got, err := VerifyPhonePassword(phone, pass, ip)
		require.NoError(t, err)
		assert.Equal(t, owner.Id, got.Id)
	})
	t.Run("simultaneous_redemption", func(t *testing.T) {
		const phone = "13900000003"
		user := seed(t, phone)
		token, code := issue(t, phone, "login", ip)
		var group sync.WaitGroup
		results := make(chan error, 2)
		for range 2 {
			group.Go(func() {
				got, err := VerifyPhoneLogin(phone, token, code)
				if err == nil && (got == nil || got.Id != user.Id) {
					err = ErrPhoneIdentity
				}
				results <- err
			})
		}
		group.Wait()
		close(results)
		count := 0
		for err := range results {
			if err == nil {
				count++
			} else {
				assert.ErrorIs(t, err, ErrPhoneCode)
			}
		}
		assert.Equal(t, 1, count)
		_, err := VerifyPhoneLogin(phone, token, code)
		assert.ErrorIs(t, err, ErrPhoneCode)
	})
	t.Run("guess_budget_and_failure_cancellation", func(t *testing.T) {
		const phone = "13900000004"
		seed(t, phone)
		token, code := issue(t, phone, "login", ip)
		wrong := "000000"
		if code == wrong {
			wrong = "111111"
		}
		for range 5 {
			_, err := VerifyPhoneLogin(phone, token, wrong)
			require.ErrorIs(t, err, ErrPhoneCode)
		}
		_, err := VerifyPhoneLogin(phone, token, code)
		assert.ErrorIs(t, err, ErrPhoneCode)
		token, code = issue(t, "13900000005", "register", ip)
		CancelPhoneChallenge(token)
		_, err = RegisterPhoneUser("13900000005", token, code, pass, "")
		assert.ErrorIs(t, err, ErrPhoneCode)
	})
	t.Run("expiry_and_account_revocation", func(t *testing.T) {
		const phone = "13900000006"
		seed(t, phone)
		token, code := issue(t, phone, "login", ip)
		flow, err := GetAuthFlow(token, AuthFlowMatch{Purpose: smsPurpose})
		require.NoError(t, err)
		assert.NotContains(t, flow.Payload, phone)
		assert.NotContains(t, flow.Payload, token)
		require.NoError(t, db.Model(flow).Update("expires_at", time.Now().Add(-time.Minute)).Error)
		_, err = VerifyPhoneLogin(phone, token, code)
		assert.ErrorIs(t, err, ErrPhoneCode)
		const stale = "13900000007"
		user := seed(t, stale)
		token, code = issue(t, stale, "login", ip)
		require.NoError(t, db.Model(user).Update("auth_version", user.AuthVersion+1).Error)
		_, err = VerifyPhoneLogin(stale, token, code)
		assert.ErrorIs(t, err, ErrPhoneIdentity)
		require.NoError(t, db.Model(user).Update("status", common.UserStatusDisabled).Error)
		_, err = VerifyPhonePassword(stale, pass, ip)
		assert.ErrorIs(t, err, ErrInvalidCredentials)
	})

	t.Run("password_sms_requires_linked_number_and_session", func(t *testing.T) {
		const phone = "13900000301"
		const otherPhone = "13900000302"
		const source = "192.0.2.101"
		user := seed(t, phone)
		seed(t, otherPhone)
		session := UserSession{SID: "password-sms", UserID: user.Id, Version: 1, Status: UserSessionStatusActive, UserAuthVersion: user.AuthVersion, ExpiresAt: time.Now().Add(time.Hour).Unix(), LoginMethod: "sms"}
		require.NoError(t, db.Create(&session).Error)
		id := AuthSessionIdentity{UserID: user.Id, UserAuthVersion: user.AuthVersion, SessionID: session.SID, SessionVersion: session.Version}
		_, _, err := NewPhoneChallenge(otherPhone, "password_change", source, id)
		require.ErrorIs(t, err, ErrPhoneIdentity)
		_, _, err = NewPhoneChallenge(phone, "password_change", source, anonymous)
		require.Error(t, err)
		token, code, err := NewPhoneChallenge(phone, "password_change", source, id)
		require.NoError(t, err)
		_, err = VerifyPhoneLogin(phone, token, code)
		require.ErrorIs(t, err, ErrPhoneCode)
		require.ErrorIs(t, BindPhone(id, phone, token, code), ErrPhoneCode)
		other := id
		other.SessionID = "another"
		_, _, err = consumePhoneCode(phone, "password_change", token, code, other)
		require.ErrorIs(t, err, ErrPhoneCode)
		const changed = "sms-change-test-password"
		require.ErrorIs(t, ChangePasswordByPhone(id, phone, token, code, "short", false), common.ErrAccountPasswordLength)
		require.ErrorIs(t, ChangePasswordByPhone(id, otherPhone, token, code, changed, false), ErrPhoneCode)
		bad := "000000"
		if code == bad {
			bad = "111111"
		}
		require.ErrorIs(t, ChangePasswordByPhone(id, phone, token, bad, changed, false), ErrPhoneCode)
		require.NoError(t, ChangePasswordByPhone(id, phone, token, code, changed, false))
		require.ErrorIs(t, ChangePasswordByPhone(id, phone, token, code, pass, false), ErrPhoneCode)
		_, err = VerifyPhonePassword(phone, pass, source)
		assert.ErrorIs(t, err, ErrInvalidCredentials)
		fresh, err := VerifyPhonePassword(phone, changed, source)
		require.NoError(t, err)
		assert.Equal(t, id.UserAuthVersion+1, fresh.AuthVersion)
		assert.Equal(t, user.Id, fresh.Id)
		require.ErrorIs(t, ValidateAuthSessionWithTx(db, id), ErrUserSessionInactive)
	})
	t.Run("password_sms_rechecks_binding_and_enrolled_factors", func(t *testing.T) {
		for i, phone := range []string{"13900000311", "13900000312", "13900000313", "13900000314"} {
			user := seed(t, phone)
			session := UserSession{SID: "change-" + phone, UserID: user.Id, Version: 1, Status: UserSessionStatusActive, UserAuthVersion: user.AuthVersion, ExpiresAt: time.Now().Add(time.Hour).Unix(), LoginMethod: "sms"}
			require.NoError(t, db.Create(&session).Error)
			id := AuthSessionIdentity{UserID: user.Id, UserAuthVersion: user.AuthVersion, SessionID: session.SID, SessionVersion: session.Version}
			token, code, err := NewPhoneChallenge(phone, PhonePasswordChangeIntent, "192.0.2.102", id)
			require.NoError(t, err)
			var want error
			switch i {
			case 0:
				require.NoError(t, ReleaseExternalIdentityWithTx(db, PhoneProvider, user.Id))
				want = ErrPhoneIdentity
			case 1, 2:
				require.NoError(t, db.Create(&TwoFA{UserId: user.Id, Secret: "fixture", IsEnabled: true}).Error)
				if i == 1 {
					want = ErrAccountPasswordState
				}
			case 3:
				require.NoError(t, db.Model(user).Update("auth_version", id.UserAuthVersion+1).Error)
				want = ErrUserSessionInactive
			}
			err = ChangePasswordByPhone(id, phone, token, code, "another-verified-password", i == 2)
			if want == nil {
				require.NoError(t, err)
			} else {
				require.ErrorIs(t, err, want)
				var original User
				require.NoError(t, db.First(&original, user.Id).Error)
				assert.True(t, common.ValidatePasswordAndHash(pass, original.Password))
			}
		}
	})
	t.Run("binding_requires_same_session", func(t *testing.T) {
		const phone = "13900000008"
		user := &User{Username: phone, Password: pass}
		require.NoError(t, user.InsertWithTx(db, 0))
		_, err := VerifyPhonePassword(phone, pass, ip)
		assert.ErrorIs(t, err, ErrInvalidCredentials, "a legacy phone-like name is not proof of ownership")
		session := UserSession{SID: "verified-session", UserID: user.Id, Version: 1, Status: UserSessionStatusActive, UserAuthVersion: user.AuthVersion, ExpiresAt: time.Now().Add(time.Hour).Unix(), LoginMethod: "password"}
		require.NoError(t, db.Create(&session).Error)
		id := AuthSessionIdentity{UserID: user.Id, UserAuthVersion: user.AuthVersion, SessionID: session.SID, SessionVersion: session.Version}
		token, code, err := NewPhoneChallenge(phone, "bind", ip, id)
		require.NoError(t, err)
		other := id
		other.SessionID = "other-session"
		assert.ErrorIs(t, BindPhone(other, phone, token, code), ErrPhoneCode)
		require.NoError(t, BindPhone(id, phone, token, code))
		found, err := HasPhone(user.Id)
		require.NoError(t, err)
		assert.True(t, found)
		assert.ErrorIs(t, UnbindPhone(id), ErrUserSessionInactive)
		advanced, err := AdvanceUserSessionAuthVersion(id.UserID, id.SessionID, id.SessionVersion, id.UserAuthVersion, id.UserAuthVersion+1)
		require.NoError(t, err)
		id.UserAuthVersion, id.SessionVersion = advanced.UserAuthVersion, advanced.Version
		common.PasswordLoginEnabled = false
		assert.ErrorIs(t, UnbindPhone(id), ErrLastLoginMethod)
		common.PasswordLoginEnabled = true
		assert.ErrorIs(t, UnbindPhone(id), ErrLastLoginMethod)
		taken := "13900000031"
		seed(t, taken)
		token, code, err = NewPhoneChallenge(taken, "bind", ip, id)
		require.NoError(t, err)
		require.ErrorIs(t, BindPhone(id, taken, token, code), ErrExternalIdentityAlreadyClaimed)
		owner, err := VerifyPhonePassword(phone, pass, ip)
		require.NoError(t, err)
		assert.Equal(t, user.Id, owner.Id, "failed replacement keeps the old sign-in usable")
		next := "13900000032"
		token, code, err = NewPhoneChallenge(next, "bind", ip, id)
		require.NoError(t, err)
		require.NoError(t, BindPhone(id, next, token, code))
		owner, err = VerifyPhonePassword(next, pass, ip)
		require.NoError(t, err)
		assert.Equal(t, user.Id, owner.Id)
		_, err = VerifyPhonePassword(phone, pass, ip)
		assert.ErrorIs(t, err, ErrInvalidCredentials)
	})
	t.Run("initial_admin_phone", func(t *testing.T) {
		const phone = "13900000033"
		require.ErrorIs(t, claimInitialRootPhone(phone), ErrPhoneIdentity)
		root := &User{Username: "ops", Password: pass, Role: common.RoleRootUser, Status: common.UserStatusEnabled}
		require.NoError(t, root.InsertWithTx(db, 0))
		require.NoError(t, db.Model(root).Update("role", common.RoleRootUser).Error)
		require.ErrorIs(t, claimInitialRootPhone("invalid"), ErrPhoneIdentity)
		require.ErrorIs(t, claimInitialRootPhone("13900000032"), ErrExternalIdentityAlreadyClaimed)
		require.NoError(t, claimInitialRootPhone(phone))
		require.NoError(t, claimInitialRootPhone(phone))
		require.ErrorIs(t, claimInitialRootPhone("13900000034"), ErrExternalIdentityAlreadyClaimed)
		found, err := VerifyPhonePassword(phone, pass, ip)
		require.NoError(t, err)
		assert.Equal(t, root.Id, found.Id)
		assert.Equal(t, "ops", found.Username)
		assert.Equal(t, root.Password, found.Password)
		var claim ExternalIdentityClaim
		require.NoError(t, db.Where("provider = ? AND user_id = ?", PhoneProvider, root.Id).First(&claim).Error)
		assert.NotContains(t, claim.Subject, phone)
	})
	t.Run("password_and_sms_limits", func(t *testing.T) {
		t.Setenv("CXY_CLUSTER", "1")
		for range 8 {
			_, err := VerifyPhonePassword("13900000009", "invalid", ip)
			require.ErrorIs(t, err, ErrInvalidCredentials)
		}
		_, err := VerifyPhonePassword("13900000009", "invalid", "192.0.2.2")
		assert.ErrorIs(t, err, ErrPhoneLimited)
		t.Setenv("CXY_SMS_DAILY_LIMIT", "1")
		_, _, err = NewPhoneChallenge("13900000010", "register", "192.0.2.4", anonymous)
		assert.ErrorIs(t, err, ErrPhoneLimited)
	})
}
