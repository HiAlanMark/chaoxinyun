package authz

const (
	ResourceChannel = "channel"

	ActionRead             = "read"
	ActionOperate          = "operate"
	ActionWrite            = "write"
	ActionSensitiveWrite   = "sensitive_write"
	ActionSecretView       = "secret_view"
	ActionCredentialsWrite = "credentials_write"
	ActionCreate           = "create"
	ActionDelete           = "delete"
)

var (
	ChannelCreate           = Permission{Resource: ResourceChannel, Action: ActionCreate}
	ChannelDelete           = Permission{Resource: ResourceChannel, Action: ActionDelete}
	ChannelRead             = Permission{Resource: ResourceChannel, Action: ActionRead}
	ChannelOperate          = Permission{Resource: ResourceChannel, Action: ActionOperate}
	ChannelWrite            = Permission{Resource: ResourceChannel, Action: ActionWrite}
	ChannelSensitiveWrite   = Permission{Resource: ResourceChannel, Action: ActionSensitiveWrite}
	ChannelCredentialsWrite = Permission{Resource: ResourceChannel, Action: ActionCredentialsWrite}
	ChannelSecretView       = Permission{Resource: ResourceChannel, Action: ActionSecretView}
)

func init() {
	RegisterResource(ResourceDefinition{
		Resource: ResourceChannel,
		LabelKey: "Channel Management",
		Actions: []ActionDefinition{
			{
				Action:         ActionRead,
				LabelKey:       "Read channels",
				DescriptionKey: "View channel lists and details without secrets.",
				DefaultRoles:   []string{BuiltInRoleAdmin},
			},
			{
				Action:         ActionOperate,
				LabelKey:       "Operate channels",
				DescriptionKey: "Test channels, refresh balances, and enable/disable individual, batch, or tagged channels.",
				DefaultRoles:   []string{BuiltInRoleAdmin},
			},
			{
				Action:         ActionWrite,
				LabelKey:       "Edit channel routing",
				DescriptionKey: "Edit non-sensitive settings such as models, groups, and routing rules.",
				DefaultRoles:   []string{BuiltInRoleAdmin},
			},
			{
				Action: ActionCreate, LabelKey: "Add channels", DescriptionKey: "Add one channel after verification without proxy or override settings.",
			},
			{
				Action: ActionDelete, LabelKey: "Delete channels", DescriptionKey: "Delete one channel after verification. Bulk deletion stays restricted.",
			},
			{
				Action:         ActionCredentialsWrite,
				LabelKey:       "Edit channel keys and upstream URLs",
				DescriptionKey: "After security verification, replace credentials or change the upstream URL of an existing channel.",
			},
			{
				Action:         ActionSensitiveWrite,
				LabelKey:       "Edit sensitive channel settings",
				DescriptionKey: "Create, delete or duplicate channels and edit sensitive settings, including keys, upstream URLs, proxies and overrides.",
			},
			{
				Action:         ActionSecretView,
				LabelKey:       "View channel secrets",
				DescriptionKey: "View the full API key of one channel after security verification.",
			},
		},
	})
}
