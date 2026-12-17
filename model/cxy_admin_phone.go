package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// ProvisionRootPhone is a host-only installation operation. Never expose it
// as an HTTP handler. Connect to an existing database without running migrations.
func ProvisionRootPhone(input string) error {
	phone := NormalizePhone(input)
	if phone == "" {
		return ErrPhoneIdentity
	}
	db, kind, err := chooseDB("SQL_DSN", false)
	if err != nil {
		return err
	}
	sqlDB, err := db.DB()
	if err != nil {
		return err
	}
	defer sqlDB.Close()
	DB = db
	common.SetDatabaseTypes(kind, kind)
	initCol()
	return claimInitialRootPhone(phone)
}

func claimInitialRootPhone(phone string) error {
	if !phonePattern.MatchString(phone) {
		return ErrPhoneIdentity
	}
	var updatedID int
	err := DB.Transaction(func(tx *gorm.DB) error {
		var install Setup
		if err := tx.First(&install).Error; err != nil {
			return err
		}
		var roots []User
		if err := lockForUpdate(tx).Select("id", "status", "password").Where("role = ?", common.RoleRootUser).Limit(2).Find(&roots).Error; err != nil {
			return err
		}
		if len(roots) != 1 || roots[0].Status != common.UserStatusEnabled || roots[0].Password == "" {
			return ErrPhoneIdentity
		}
		id := roots[0].Id
		var existing ExternalIdentityClaim
		err := tx.Where("provider = ? AND user_id = ?", PhoneProvider, id).First(&existing).Error
		if err == nil {
			if existing.Subject == phoneSubject(phone) {
				return nil
			}
			return ErrExternalIdentityAlreadyClaimed
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if err := ClaimExternalIdentityWithTx(tx, PhoneProvider, phoneSubject(phone), id); err != nil {
			return err
		}
		if _, err := IncrementUserAuthVersionWithTx(tx, id); err != nil {
			return err
		}
		updatedID = id
		return nil
	})
	if err != nil || updatedID == 0 {
		return err
	}
	return PublishUserAuthCache(updatedID)
}
