/** Which address of the database to use. Neon gives two names for one database: with "-pooler" many visitors share few connections, without it one connection stays ours. */
export const shared = url => url?.trim().replace(/@(ep-[a-z0-9-]+?)(-pooler)?\.(?=[^/@]*neon\.tech)/, '@$1-pooler.');
export const direct = url => url?.trim().replace(/@(ep-[a-z0-9-]+?)-pooler\./, '@$1.');
