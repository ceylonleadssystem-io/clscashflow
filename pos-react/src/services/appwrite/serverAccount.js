/** Takes the place of the "appwrite" package when the POS is built for our own server (VITE_ACCOUNTS=server, see vite.config.js). */
import "../../../../assets/account-client.js";

export const { Account, Client, ID } = globalThis.Appwrite;
