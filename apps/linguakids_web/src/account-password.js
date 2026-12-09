export const passwordMinimum = 12;
export const passwordHint = "Use at least 12 characters, including uppercase and lowercase letters, a number, and a symbol.";
const lengthLimitHint = "Use a password no longer than 72 bytes.";

export function passwordChecks(password = "") {
  const value = typeof password === "string" ? password : "";
  return [
    { label: "At least 12 characters", met: value.length >= passwordMinimum },
    { label: "An uppercase letter", met: /[A-Z]/.test(value) },
    { label: "A lowercase letter", met: /[a-z]/.test(value) },
    { label: "A number", met: /[0-9]/.test(value) },
    { label: "A symbol", met: /[!-\/:-@[-`{-~]/.test(value) },
    { label: lengthLimitHint, met: new TextEncoder().encode(value).length <= 72 },
  ];
}

export function requireStrongPassword(password) {
  const checks = passwordChecks(password);
  if (checks.slice(0, -1).some(check => !check.met)) throw new Error(passwordHint);
  if (!checks.at(-1).met) throw new Error(lengthLimitHint);
}
