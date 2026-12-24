import { promises } from './fs.mjs';
export const { readFile, readdir, stat, lstat, access, writeFile, mkdir, unlink, rename, rm, copyFile, realpath } =
  promises;
export default promises;
