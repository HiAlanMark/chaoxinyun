package model

import (
	"crypto/rand"
	"fmt"
	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"os"
	"strings"
	"testing"
	"time"
)

func TestCustomerTeamsDatabaseMatrix(t *testing.T) {
	t.Run("postgres", func(t *testing.T) {
		dsn := os.Getenv("TEST_POSTGRES_DSN")
		require.True(t, common.ValidPostgreSQLDSN(dsn))
		db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
		require.NoError(t, err)
		pool, err := db.DB()
		require.NoError(t, err)

		prev, kind := DB, common.MainDatabaseType()
		DB = db
		common.SetMainDatabaseType(common.DatabaseTypePostgreSQL)
		initCol()
		t.Cleanup(func() { DB = prev; common.SetMainDatabaseType(kind); initCol(); require.NoError(t, pool.Close()) })
		schema := []any{&User{}, &UserSession{}, &CustomerTeam{}, &CustomerMember{}, &CustomerInvitation{}}
		require.NoError(t, db.AutoMigrate(schema...))
		var ids []int
		t.Cleanup(func() {
			if len(ids) == 0 {
				return
			}
			own := db.Model(&CustomerTeam{}).Select("id").Where("owner_id IN ?", ids)
			require.NoError(t, db.Where("team_id IN (?)", own).Delete(&CustomerInvitation{}).Error)
			require.NoError(t, db.Where("user_id IN ?", ids).Delete(&CustomerMember{}).Error)
			require.NoError(t, db.Where("owner_id IN ?", ids).Delete(&CustomerTeam{}).Error)
			require.NoError(t, db.Where("user_id IN ?", ids).Delete(&UserSession{}).Error)
			require.NoError(t, db.Unscoped().Where("id IN ?", ids).Delete(&User{}).Error)
		})
		account := func() AuthSessionIdentity {
			user := User{Username: "team-" + rand.Text()[:12], AffCode: rand.Text()[:6], Status: common.UserStatusEnabled, Role: common.RoleCommonUser, AuthVersion: 1}
			require.NoError(t, db.Create(&user).Error)
			ids = append(ids, user.Id)
			session := UserSession{SID: rand.Text(), UserID: user.Id, UserAuthVersion: 1, Version: 1, Status: UserSessionStatusActive, RefreshHash: teamDigest(rand.Text()), ExpiresAt: time.Now().Add(time.Hour).Unix()}
			require.NoError(t, db.Create(&session).Error)
			return AuthSessionIdentity{UserID: user.Id, SessionID: session.SID, UserAuthVersion: 1, SessionVersion: 1}
		}
		owner, member, other, third := account(), account(), account(), account()
		action := func(actor AuthSessionIdentity, change TeamChange) TeamResult {
			t.Helper()
			result, err := ChangeTeam(actor, change)
			require.NoError(t, err)
			return result
		}
		fail := func(actor AuthSessionIdentity, change TeamChange, want error) {
			t.Helper()
			result, err := ChangeTeam(actor, change)
			require.ErrorIs(t, err, want)
			require.Empty(t, result.Code)
		}
		fail(owner, TeamChange{Action: "create", Name: "  ", Alias: "owner"}, ErrTeamInvalid)
		fail(owner, TeamChange{Action: "create", Name: "A", Alias: strings.Repeat("用", 25)}, ErrTeamInvalid)
		team := action(owner, TeamChange{Action: "create", Name: "测试团队", Alias: "owner"}).TeamID
		another := action(other, TeamChange{Action: "create", Name: "Second", Alias: "other"}).TeamID
		require.NoError(t, db.AutoMigrate(schema...))
		require.True(t, db.Migrator().HasIndex(&CustomerMember{}, "idx_customer_membership"))
		_, err = ReadTeamDirectory(other, team)
		require.ErrorIs(t, err, ErrTeamPermission)
		fail(other, TeamChange{Action: "invite", TeamID: team}, ErrTeamPermission)
		invite := action(owner, TeamChange{Action: "invite", TeamID: team})
		require.NotEmpty(t, invite.Code)
		require.Equal(t, team, action(member, TeamChange{Action: "preview", Code: invite.Code}).TeamID)
		fail(member, TeamChange{Action: "join", Code: invite.Code, Alias: "member", TeamID: another}, ErrTeamInvite)
		action(member, TeamChange{Action: "join", Code: invite.Code, Alias: "member", TeamID: team})
		fail(third, TeamChange{Action: "join", Code: invite.Code, Alias: "other", TeamID: team}, ErrTeamInvite)
		fail(member, TeamChange{Action: "invite", TeamID: team}, ErrTeamPermission)
		fail(member, TeamChange{Action: "rename", TeamID: team, Name: "Test"}, ErrTeamPermission)
		fail(owner, TeamChange{Action: "close", TeamID: team}, ErrTeamNotEmpty)
		next := action(owner, TeamChange{Action: "invite", TeamID: team})
		view, err := ReadTeamDirectory(member, team)
		require.NoError(t, err)
		require.Len(t, view.Members, 2)
		require.Empty(t, view.Invites)
		require.True(t, view.Members[1].Self)
		require.True(t, view.Members[0].Owner)
		memberID := view.Members[1].ID
		ownerView, err := ReadTeamDirectory(owner, team)
		require.NoError(t, err)
		require.Len(t, ownerView.Invites, 1)
		data, err := common.Marshal(ownerView)
		require.NoError(t, err)
		for _, excluded := range []string{next.Code, "owner_id", "user_id", "digest", "issuer_id", "phone", "email", "quota", "access_token"} {
			require.NotContains(t, string(data), excluded)
		}
		fail(other, TeamChange{Action: "remove", TeamID: another, MemberID: memberID}, ErrTeamPermission)
		fail(other, TeamChange{Action: "revoke", TeamID: another, InvitationID: ownerView.Invites[0].ID}, ErrTeamInvite)
		action(owner, TeamChange{Action: "revoke", TeamID: team, InvitationID: ownerView.Invites[0].ID})
		fail(third, TeamChange{Action: "preview", Code: next.Code}, ErrTeamInvite)
		action(owner, TeamChange{Action: "promote", TeamID: team, MemberID: memberID})
		pending := action(member, TeamChange{Action: "invite", TeamID: team})
		fail(member, TeamChange{Action: "remove", TeamID: team, MemberID: view.Members[0].ID}, ErrTeamPermission)
		action(owner, TeamChange{Action: "demote", TeamID: team, MemberID: memberID})
		fail(third, TeamChange{Action: "preview", Code: pending.Code}, ErrTeamInvite)
		fail(member, TeamChange{Action: "invite", TeamID: team}, ErrTeamPermission)
		expired := action(owner, TeamChange{Action: "invite", TeamID: team})
		require.NoError(t, db.Model(&CustomerInvitation{}).Where("team_id = ?", team).Update("expires_at", time.Now().Unix()-1).Error)
		fail(third, TeamChange{Action: "join", Code: expired.Code, Alias: "third", TeamID: team}, ErrTeamInvite)
		token := action(owner, TeamChange{Action: "invite", TeamID: team})
		results := make(chan error, 2)
		for _, actor := range []AuthSessionIdentity{third, other} {
			go func() {
				_, attempt := ChangeTeam(actor, TeamChange{Action: "join", TeamID: team, Alias: fmt.Sprintf("member %d", actor.UserID), Code: token.Code})
				results <- attempt
			}()
		}
		attempts := []error{<-results, <-results}
		require.ElementsMatch(t, []error{nil, ErrTeamInvite}, attempts)
		action(member, TeamChange{Action: "leave", TeamID: team})
		_, err = ReadTeamDirectory(member, team)
		require.ErrorIs(t, err, ErrTeamPermission)
		view, err = ReadTeamDirectory(owner, team)
		require.NoError(t, err)
		require.Len(t, view.Members, 2)
		action(owner, TeamChange{Action: "remove", TeamID: team, MemberID: view.Members[1].ID})
		action(owner, TeamChange{Action: "close", TeamID: team})
		view, err = ReadTeamDirectory(owner, 0)
		require.NoError(t, err)
		require.Empty(t, view.Teams)
		// Account deletion revokes issued invitations and membership, including
		// managed teams. Other people's teams are preserved.
		created := action(owner, TeamChange{Action: "create", Name: "Temporary", Alias: "owner"}).TeamID
		ownerKey := action(owner, TeamChange{Action: "invite", TeamID: created})
		action(third, TeamChange{Action: "join", TeamID: created, Alias: "viewer", Code: ownerKey.Code})
		otherKey := action(other, TeamChange{Action: "invite", TeamID: another})
		action(owner, TeamChange{Action: "join", TeamID: another, Alias: "manager", Code: otherKey.Code})
		second, err := ReadTeamDirectory(other, another)
		require.NoError(t, err)
		require.Len(t, second.Members, 2)
		action(other, TeamChange{Action: "promote", MemberID: second.Members[1].ID, TeamID: another})
		shared := action(owner, TeamChange{Action: "invite", TeamID: another})
		exclusive := action(owner, TeamChange{Action: "invite", TeamID: created})
		require.NoError(t, db.Transaction(func(tx *gorm.DB) error { return removeCustomerMemberships(tx, owner.UserID) }))
		fail(member, TeamChange{Action: "preview", Code: shared.Code}, ErrTeamInvite)
		fail(member, TeamChange{Action: "preview", Code: exclusive.Code}, ErrTeamInvite)
		second, err = ReadTeamDirectory(other, another)
		require.NoError(t, err)
		require.Len(t, second.Members, 1)
		_, err = ReadTeamDirectory(third, created)
		require.ErrorIs(t, err, ErrTeamPermission)
		stale := owner
		stale.SessionVersion++
		fail(stale, TeamChange{Action: "create", Name: "Ghost", Alias: "x"}, ErrUserSessionInactive)
	})
}
