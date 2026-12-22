package authz

// Operations are assigned to individual administrators. They carry no default
// grants and do not imply access to general system settings or provider secrets.
const ResourceOperations = "operations"

var (
	OperationsPricing       = Permission{Resource: ResourceOperations, Action: "pricing"}
	OperationsBalance       = Permission{Resource: ResourceOperations, Action: "balance"}
	OperationsMembers       = Permission{Resource: ResourceOperations, Action: "members"}
	OperationsGroups        = Permission{Resource: ResourceOperations, Action: "groups"}
	OperationsAnnouncements = Permission{Resource: ResourceOperations, Action: "announcements"}
	OperationsUsage         = Permission{Resource: ResourceOperations, Action: "usage"}
)

func init() {
	RegisterResource(ResourceDefinition{
		Resource: ResourceOperations, LabelKey: "Platform operations",
		Actions: []ActionDefinition{
			{Action: OperationsPricing.Action, LabelKey: "Edit model prices", DescriptionKey: "Review, preview and change model prices and billing rules."},
			{Action: OperationsMembers.Action, LabelKey: "Assign user groups", DescriptionKey: "Change the billing group of individual users."},
			{Action: OperationsBalance.Action, LabelKey: "Adjust user balances", DescriptionKey: "Add, deduct or set the wallet balance of regular users. Every adjustment is audited."},
			{Action: OperationsGroups.Action, LabelKey: "Manage model groups", DescriptionKey: "Manage group rates, available groups and model presets."},
			{Action: OperationsAnnouncements.Action, LabelKey: "Manage announcements", DescriptionKey: "Publish service notices and manage platform announcements."},
			{Action: OperationsUsage.Action, LabelKey: "View site-wide usage logs", DescriptionKey: "View and export usage logs and review tasks across accounts."},
		},
	})
}
