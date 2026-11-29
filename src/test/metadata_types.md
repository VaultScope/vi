> ## Documentation Index
> Fetch the complete documentation index at: https://docs.discord.com/llms.txt
> Use this file to discover all available pages before exploring further.

# Application Role Connection Metadata

> Complete reference for application role connection metadata objects.

A representation of role connection metadata for an [application](https://docs.discord.com/developers/resources/application.md).

When a guild has added a bot and that bot has configured its [`role_connections_verification_url`](https://docs.discord.com/developers/resources/application#application-object) (in the developer portal), the application will render as a potential verification method in the guild's role verification configuration.

If an application has configured role connection metadata, its metadata will appear in the role verification configuration when the application has been added as a verification method to the role.

When a user connects their account using the bot's [`role_connections_verification_url`](https://docs.discord.com/developers/resources/application#application-object), the bot will [update a user's role connection with metadata](https://docs.discord.com/developers/resources/user.md#update-current-user-application-role-connection) using the OAuth2 `role_connections.write` scope.

### Application Role Connection Metadata Object

###### Application Role Connection Metadata Structure

| Field | Type | Description |
| - | - | - |
| type | [ApplicationRoleConnectionMetadataType](https://docs.discord.com/developers/resources/application-role-connection-metadata.md#application-role-connection-metadata-object-application-role-connection-metadata-type) | type of metadata value |
| key | string | dictionary key for the metadata field (must be `a-z`, `0-9`, or `_` characters; 1-50 characters) |
| name | string | name of the metadata field (1-100 characters) |
| name\_localizations? | dictionary with keys in [available locales](https://docs.discord.com/developers/reference.md#locales) | translations of the name |
| description | string | description of the metadata field (1-200 characters) |
| description\_localizations? | dictionary with keys in [available locales](https://docs.discord.com/developers/reference.md#locales) | translations of the description |

###### Application Role Connection Metadata Type

| Type | Value | Description |
| - | - | - |
| INTEGER\_LESS\_THAN\_OR\_EQUAL | 1 | the metadata value (`integer`) is less than or equal to the guild's configured value (`integer`) |
| INTEGER\_GREATER\_THAN\_OR\_EQUAL | 2 | the metadata value (`integer`) is greater than or equal to the guild's configured value (`integer`) |
| INTEGER\_EQUAL | 3 | the metadata value (`integer`) is equal to the guild's configured value (`integer`) |
| INTEGER\_NOT\_EQUAL | 4 | the metadata value (`integer`) is not equal to the guild's configured value (`integer`) |
| DATETIME\_LESS\_THAN\_OR\_EQUAL | 5 | the metadata value (`ISO8601 string`) is less than or equal to the guild's configured value (`integer`; `days before current date`) |
| DATETIME\_GREATER\_THAN\_OR\_EQUAL | 6 | the metadata value (`ISO8601 string`) is greater than or equal to the guild's configured value (`integer`; `days before current date`) |
| BOOLEAN\_EQUAL | 7 | the metadata value (`integer`) is equal to the guild's configured value (`integer`; `1`) |
| BOOLEAN\_NOT\_EQUAL | 8 | the metadata value (`integer`) is not equal to the guild's configured value (`integer`; `1`) |

> [!NOTE]
>
> Each metadata type offers a comparison operation that allows guilds to configure role requirements based on metadata values stored by the bot. Bots specify a `metadata value` for each user and guilds specify the required `guild's configured value` within the guild role settings.

## Get Application Role Connection Metadata Records

GET
/applications/[{application.id}](https://docs.discord.com/developers/resources/application.md#application-object)/role-connections/metadata

Returns a list of [application role connection metadata](https://docs.discord.com/developers/resources/application-role-connection-metadata.md#application-role-connection-metadata-object) objects for the given application.

## Update Application Role Connection Metadata Records

PUT
/applications/[{application.id}](https://docs.discord.com/developers/resources/application.md#application-object)/role-connections/metadata

Updates and returns a list of [application role connection metadata](https://docs.discord.com/developers/resources/application-role-connection-metadata.md#application-role-connection-metadata-object) objects for the given application.

> [!NOTE]
>
> An application can have a maximum of 5 metadata records.
