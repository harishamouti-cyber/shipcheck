/** No file system in the browser: anything that reaches for one reports it clearly. */
const no = (name: string) => () => {
  throw new Error(`${name} isn't available in the browser`);
};
export const readFileSync = no("readFileSync");
export const readdirSync = no("readdirSync");
export const statSync = no("statSync");
export const lstatSync = no("lstatSync");
export const existsSync = () => false;
export const openSync = no("openSync");
export const readSync = no("readSync");
export const closeSync = no("closeSync");
export const readlinkSync = no("readlinkSync");
export const mkdirSync = no("mkdirSync");
export const writeFileSync = no("writeFileSync");
export default { readFileSync, readdirSync, statSync, lstatSync, existsSync, openSync, readSync, closeSync, readlinkSync, mkdirSync, writeFileSync };
