package controller

import (
	"errors"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

func teamError(c *gin.Context, err error) {
	var message *common.Message
	switch {
	case errors.As(err, &message):
		common.ApiError(c, message)
	case errors.Is(err, model.ErrUserSessionInactive):
		writeAuthSessionError(c, err)
	default:
		common.ApiErrorT(c, "Team data is temporarily unavailable. Please try again.")
	}
}

func GetCustomerTeams(c *gin.Context) {
	who, ok := requireBrowserSession(c)
	if !ok {
		return
	}
	id, err := strconv.Atoi(c.DefaultQuery("team_id", "0"))
	if err != nil || id < 0 {
		common.ApiError(c, model.ErrTeamInvalid)
		return
	}
	data, err := model.ReadTeamDirectory(who, id)
	if err != nil {
		teamError(c, err)
		return
	}
	common.ApiSuccess(c, data)
}

func UpdateCustomerTeam(c *gin.Context) {
	who, ok := requireBrowserSession(c)
	if !ok {
		return
	}
	var in model.TeamChange
	if err := c.ShouldBindJSON(&in); err != nil {
		common.ApiError(c, model.ErrTeamInvalid)
		return
	}
	result, err := model.ChangeTeam(who, in)
	// Only the allowlisted operation is recorded. Team names, nicknames and
	// invitation material stay out of the request audit record.
	action := "team.change"
	switch in.Action {
	case "create", "preview", "join", "invite", "alias", "rename", "leave", "remove", "revoke", "promote", "demote", "close":
		action = "team." + in.Action
	}
	model.RecordAuditLog(c, model.AuditLog{UserId: who.UserID, ActorRole: c.GetInt("role"), Category: model.AuditCategoryOperation, Action: action, Success: err == nil})
	if err != nil {
		teamError(c, err)
		return
	}
	common.ApiSuccess(c, result)
}
