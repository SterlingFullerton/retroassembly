export const defaultRedirectTo = '/library'

export type AuthMode = 'local' | 'oidc'

/** The shortest password a new account or a password change may have: MinPasswordLength on the server, which a server
 * test holds to this */
export const minPasswordLength = 8

/**
 * What a new account's name, or a new name for one, may be: 2 to 32 letters a to z, digits, dots, dashes and
 * underscores. ValidUsername on the server, which a server test holds to this. Spread onto the name's input; a name
 * typed to log in isn't checked, as accounts made before the rule keep their names
 */
export const usernameRule = { maxLength: 32, minLength: 2, pattern: String.raw`[A-Za-z0-9._\-]+` }

/** How many accounts one browser keeps signed in at once: MaxDeviceAccounts on the server */
export const maxDeviceAccounts = 5
