package model

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// A team is a membership directory. It never grants platform roles or
// access to another user's API keys, request logs, or wallet.
type CustomerTeam struct {
	ID        int    `json:"id"`
	Name      string `json:"name" gorm:"size:64;not null"`
	OwnerID   int    `json:"-" gorm:"index;not null"`
	CreatedAt int64  `json:"created_at"`
}

type CustomerMember struct {
	ID        int    `json:"id"`
	TeamID    int    `json:"-" gorm:"not null;uniqueIndex:idx_customer_membership,priority:1"`
	UserID    int    `json:"-" gorm:"not null;index;uniqueIndex:idx_customer_membership,priority:2"`
	Alias     string `json:"alias" gorm:"size:48;not null"`
	Manager   bool   `json:"manager"`
	CreatedAt int64  `json:"created_at"`
}

type CustomerInvitation struct {
	ID        int    `json:"id"`
	TeamID    int    `json:"-" gorm:"not null;index"`
	IssuerID  int    `json:"-" gorm:"not null;index"`
	Digest    string `json:"-" gorm:"type:char(64);not null;uniqueIndex"`
	ExpiresAt int64  `json:"expires_at" gorm:"index"`
	CreatedAt int64  `json:"created_at"`
}

type TeamMemberView struct {
	CustomerMember
	Owner bool `json:"owner"`
	Self  bool `json:"self"`
}
type TeamDirectory struct {
	Teams   []CustomerTeam       `json:"teams"`
	Active  *CustomerTeam        `json:"active"`
	Members []TeamMemberView     `json:"members"`
	Invites []CustomerInvitation `json:"invitations"`
}

var (
	ErrTeamPermission = common.NewMessage("This team is unavailable or you do not have permission.")
	ErrTeamInvalid    = common.NewMessage("Check the team name, member name and action.")
	ErrTeamInvite     = common.NewMessage("This invitation is invalid, expired or has already been used.")
	ErrTeamJoined     = common.NewMessage("You are already a member of this team.")
	ErrTeamLimit      = common.NewMessage("The team or invitation limit has been reached.")
	ErrTeamNotEmpty   = common.NewMessage("Remove all other members before closing the team.")
)

func checkTeamIdentity(tx *gorm.DB, identity AuthSessionIdentity) error {
	if _, personalToken := ParseAccessTokenSessionID(identity.SessionID); personalToken {
		return ErrTeamPermission
	}
	return ValidateAuthSessionWithTx(tx, identity)
}

// List only the signed-in user's teams. Resolve the requested team from
// that list and check membership again under its lock before reading a roster.
func ReadTeamDirectory(identity AuthSessionIdentity, teamID int) (TeamDirectory, error) {
	result := TeamDirectory{Teams: []CustomerTeam{}, Members: []TeamMemberView{}, Invites: []CustomerInvitation{}}
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := checkTeamIdentity(tx, identity); err != nil {
			return err
		}
		memberships := tx.Model(&CustomerMember{}).Select("team_id").Where("user_id = ?", identity.UserID)
		if err := tx.Where("id IN (?)", memberships).Order("id ASC").Find(&result.Teams).Error; err != nil {
			return err
		}
		if len(result.Teams) == 0 && teamID == 0 {
			return nil
		}
		if teamID == 0 {
			teamID = result.Teams[0].ID
		}
		if !slices.ContainsFunc(result.Teams, func(t CustomerTeam) bool { return t.ID == teamID }) {
			return ErrTeamPermission
		}
		team, me, err := teamForActor(tx, teamID, identity.UserID)
		if err != nil {
			return err
		}
		result.Active = &team
		var members []CustomerMember
		if err := lockForUpdate(tx).Where("team_id = ?", team.ID).Order("id ASC").Find(&members).Error; err != nil {
			return err
		}
		for _, m := range members {
			result.Members = append(result.Members, TeamMemberView{CustomerMember: m, Owner: m.UserID == team.OwnerID, Self: m.ID == me.ID})
		}
		if me.Manager || team.OwnerID == identity.UserID {
			return lockForUpdate(tx).Where("team_id = ? AND expires_at > ?", teamID, time.Now().Unix()).Order("id DESC").Find(&result.Invites).Error
		}
		return nil
	})
	if err != nil {
		return TeamDirectory{}, err
	}
	return result, nil
}

func teamForActor(tx *gorm.DB, teamID, userID int) (CustomerTeam, CustomerMember, error) {
	var team CustomerTeam
	var member CustomerMember
	if teamID <= 0 {
		return team, member, ErrTeamPermission
	}
	if err := lockForUpdate(tx).First(&team, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			err = ErrTeamPermission
		}
		return team, member, err
	}
	if err := lockForUpdate(tx).Where("team_id = ? AND user_id = ?", teamID, userID).First(&member).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			err = ErrTeamPermission
		}
		return team, member, err
	}
	return team, member, nil
}

type TeamChange struct {
	Action       string `json:"action"`
	TeamID       int    `json:"team_id"`
	Name         string `json:"name"`
	Alias        string `json:"alias"`
	Code         string `json:"code"`
	MemberID     int    `json:"member_id"`
	InvitationID int    `json:"invitation_id"`
}
type TeamResult struct {
	TeamID    int    `json:"team_id"`
	Name      string `json:"name,omitempty"`
	Code      string `json:"code,omitempty"`
	ExpiresAt int64  `json:"expires_at,omitempty"`
}

func validTeamText(value string, limit int) bool {
	return value != "" && utf8.ValidString(value) && utf8.RuneCountInString(value) <= limit && !strings.ContainsFunc(value, func(r rune) bool { return !unicode.IsPrint(r) })
}

func teamDigest(code string) string {
	digest := sha256.Sum256([]byte("customer-invitation:" + code))
	return hex.EncodeToString(digest[:])
}

func changeMembership(tx *gorm.DB, userID int, in TeamChange, result *TeamResult) error {
	if in.Action != "preview" && !validTeamText(in.Alias, 24) {
		return ErrTeamInvalid
	}
	var count int64
	if err := tx.Model(&CustomerMember{}).Where("user_id = ?", userID).Count(&count).Error; err != nil {
		return err
	}
	if count >= 50 {
		return ErrTeamLimit
	}
	if in.Action == "create" {
		if !validTeamText(in.Name, 32) {
			return ErrTeamInvalid
		}
		team := CustomerTeam{Name: in.Name, OwnerID: userID}
		if err := tx.Create(&team).Error; err != nil {
			return err
		}
		result.TeamID = team.ID
	} else {
		if len(in.Code) < 24 || len(in.Code) > 100 {
			return ErrTeamInvite
		}
		var invite CustomerInvitation
		digest := teamDigest(in.Code)
		// Discover its team first so all writes serialize in the same order.
		if err := tx.Where("digest = ?", digest).First(&invite).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTeamInvite
			}
			return err
		}
		var team CustomerTeam
		if err := lockForUpdate(tx).First(&team, invite.TeamID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTeamInvite
			}
			return err
		}
		if err := lockForUpdate(tx).Where("team_id = ? AND digest = ? AND expires_at > ?", team.ID, digest, time.Now().Unix()).First(&invite).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTeamInvite
			}
			return err
		}
		if err := tx.Model(&CustomerMember{}).Where("team_id = ? AND user_id = ?", team.ID, userID).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return ErrTeamJoined
		}
		result.TeamID = team.ID
		result.Name = team.Name
		result.ExpiresAt = invite.ExpiresAt
		if in.Action == "preview" {
			return nil
		}
		if in.TeamID != team.ID {
			return ErrTeamInvite
		}
		del := tx.Where("id = ? AND team_id = ? AND digest = ? AND expires_at > ?", invite.ID, team.ID, digest, time.Now().Unix()).Delete(&CustomerInvitation{})
		if del.Error != nil {
			return del.Error
		}
		if del.RowsAffected != 1 {
			return ErrTeamInvite
		}
	}
	return tx.Create(&CustomerMember{TeamID: result.TeamID, UserID: userID, Alias: in.Alias}).Error
}

func ChangeTeam(identity AuthSessionIdentity, in TeamChange) (TeamResult, error) {
	in.Name = strings.TrimSpace(in.Name)
	in.Alias = strings.TrimSpace(in.Alias)
	in.Code = strings.TrimSpace(in.Code)
	result := TeamResult{}
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := checkTeamIdentity(tx, identity); err != nil {
			return err
		}
		uid := identity.UserID
		switch in.Action {
		case "create", "preview", "join":
			return changeMembership(tx, uid, in, &result)
		}
		team, me, err := teamForActor(tx, in.TeamID, uid)
		if err != nil {
			return err
		}
		owner := team.OwnerID == uid
		manager := owner || me.Manager
		result.TeamID = team.ID
		switch in.Action {
		case "alias":
			if !validTeamText(in.Alias, 24) {
				return ErrTeamInvalid
			}
			return tx.Model(&me).Update("alias", in.Alias).Error
		case "rename":
			if !owner {
				return ErrTeamPermission
			}
			if !validTeamText(in.Name, 32) {
				return ErrTeamInvalid
			}
			return tx.Model(&team).Update("name", in.Name).Error
		case "invite":
			if !manager {
				return ErrTeamPermission
			}
			now := time.Now()
			if err := tx.Where("team_id = ? AND expires_at <= ?", team.ID, now.Unix()).Delete(&CustomerInvitation{}).Error; err != nil {
				return err
			}
			var count int64
			if err := tx.Model(&CustomerInvitation{}).Where("team_id = ?", team.ID).Count(&count).Error; err != nil {
				return err
			}
			if count >= 50 {
				return ErrTeamLimit
			}
			result.Code = rand.Text()
			result.ExpiresAt = now.Add(24 * time.Hour).Unix()
			return tx.Create(&CustomerInvitation{TeamID: team.ID, IssuerID: uid, Digest: teamDigest(result.Code), ExpiresAt: result.ExpiresAt}).Error
		case "revoke":
			if !manager || in.InvitationID <= 0 {
				return ErrTeamPermission
			}
			del := tx.Where("team_id = ? AND id = ?", team.ID, in.InvitationID).Delete(&CustomerInvitation{})
			if del.Error != nil {
				return del.Error
			}
			if del.RowsAffected != 1 {
				return ErrTeamInvite
			}
			return nil
		case "close":
			if !owner {
				return ErrTeamPermission
			}
			var count int64
			if err := tx.Model(&CustomerMember{}).Where("team_id = ?", team.ID).Count(&count).Error; err != nil {
				return err
			}
			if count != 1 {
				return ErrTeamNotEmpty
			}
			if err := tx.Where("team_id = ?", team.ID).Delete(&CustomerInvitation{}).Error; err != nil {
				return err
			}
			if err := tx.Delete(&me).Error; err != nil {
				return err
			}
			result.TeamID = 0
			return tx.Delete(&team).Error
		case "leave", "remove", "promote", "demote":
			var target CustomerMember
			if in.Action == "leave" {
				target = me
				if owner {
					return ErrTeamPermission
				}
				result.TeamID = 0
			} else {
				if !manager || in.MemberID <= 0 || in.MemberID == me.ID {
					return ErrTeamPermission
				}
				if err := lockForUpdate(tx).Where("id = ? AND team_id = ?", in.MemberID, team.ID).First(&target).Error; err != nil {
					if errors.Is(err, gorm.ErrRecordNotFound) {
						return ErrTeamPermission
					}
					return err
				}
				if target.UserID == team.OwnerID || (!owner && (target.Manager || in.Action != "remove")) {
					return ErrTeamPermission
				}
			}
			// A former manager cannot leave outstanding invitations behind.
			if in.Action != "promote" {
				if err := tx.Where("team_id = ? AND issuer_id = ?", team.ID, target.UserID).Delete(&CustomerInvitation{}).Error; err != nil {
					return err
				}
			}
			if in.Action == "promote" || in.Action == "demote" {
				return tx.Model(&target).Update("manager", in.Action == "promote").Error
			}
			return tx.Delete(&target).Error
		default:
			return ErrTeamInvalid
		}
	})
	if err != nil {
		return TeamResult{}, err
	}
	return result, nil
}

// Called after locking the account in the deletion transaction. Never
// transfer team privileges to a different account implicitly.
func removeCustomerMemberships(tx *gorm.DB, userID int) error {
	if !tx.Migrator().HasTable(&CustomerTeam{}) {
		return nil
	}
	var teams []CustomerTeam
	memberships := tx.Model(&CustomerMember{}).Select("team_id").Where("user_id = ?", userID)
	if err := lockForUpdate(tx).Where("owner_id = ? OR id IN (?)", userID, memberships).Order("id ASC").Find(&teams).Error; err != nil {
		return err
	}
	for _, team := range teams {
		if team.OwnerID != userID {
			continue
		}
		if err := tx.Where("team_id = ?", team.ID).Delete(&CustomerInvitation{}).Error; err != nil {
			return err
		}
		if err := tx.Where("team_id = ?", team.ID).Delete(&CustomerMember{}).Error; err != nil {
			return err
		}
		if err := tx.Delete(&team).Error; err != nil {
			return err
		}
	}
	if err := tx.Where("issuer_id = ?", userID).Delete(&CustomerInvitation{}).Error; err != nil {
		return err
	}
	return tx.Where("user_id = ?", userID).Delete(&CustomerMember{}).Error
}
