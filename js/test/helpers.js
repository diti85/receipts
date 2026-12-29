/** Option names are snake_case in the shared files and camelCase in JavaScript. */
export const camel = (options = {}) =>
  Object.fromEntries(
    Object.entries(options).map(([k, v]) => [k.replace(/_(.)/g, (_, c) => c.toUpperCase()), v]),
  );
