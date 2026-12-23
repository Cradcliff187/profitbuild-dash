/** Same roles, any order. Lets a role re-check that found nothing new skip the re-render. */
export const sameRoles = (a: string[], b: string[]) => a.length === b.length && a.every((role) => b.includes(role));
