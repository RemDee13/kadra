// Vite sets these for the whole process when they are unset, NODE_ENV from its command and
// the rest from the project's .env files, and never unsets them: a program that bundled
// with kadra would go on as if it were a production build.
const VITE_ENV_KEYS = ['NODE_ENV', 'VITE_USER_NODE_ENV', 'BROWSER', 'BROWSER_ARGS'] as const;

let holders = 0;
let unsetBefore: string[] = [];

/**
 * Lets Vite set the process environment it needs until the returned release is called.
 * Once the last holder releases, the variables that were unset before the first hold
 * are unset again. Calling a release more than once is harmless.
 */
export function holdViteEnv(): () => void {
  if (holders === 0) unsetBefore = VITE_ENV_KEYS.filter((key) => process.env[key] === undefined);
  holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders > 0) return;
    for (const key of unsetBefore) Reflect.deleteProperty(process.env, key);
  };
}

export async function withViteEnv<T>(run: () => Promise<T>): Promise<T> {
  const release = holdViteEnv();
  try {
    return await run();
  } finally {
    release();
  }
}
