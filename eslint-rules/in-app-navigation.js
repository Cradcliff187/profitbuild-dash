/**
 * Blocks `window.location` as a way to follow an in-app link.
 *
 * Why: assigning `window.location.href` (or calling `.assign()` / `.replace()`)
 * reloads the whole app — the bundle is re-parsed, every query refetched, and
 * everything a page was remembering (scroll position, search, filters, sort,
 * a half-typed form) is gone. On a phone that is seconds of loader for what
 * should be an instant page change. Ten in-app links did this before Dec 2026
 * (docs/MOBILE_USABILITY_PLAN.md, finding 5).
 *
 * Use React Router instead: `useNavigate()` or `<Link>`.
 *
 * Not blocked: `window.location.reload()` (a deliberate reload), reading
 * `window.location.*`, and `window.open(...)` for external pages. If a full
 * navigation really is intended (an external site in the same tab), disable
 * the rule on that line and say why.
 *
 * Shared by eslint.config.js (editor + `npm run lint`) and
 * eslint.navigation.config.js (`npm run lint:navigation`, which is part of
 * `npm run pre-deploy` and therefore of the PR check).
 */
const message =
  "Do not navigate with window.location — it reloads the whole app and wipes page state. " +
  "Use React Router (useNavigate / <Link>). See eslint-rules/in-app-navigation.js.";

export const noWindowLocationNavigation = [
  "error",
  {
    // window.location.href = "..."  /  document.location.href = "..."
    selector:
      "AssignmentExpression[left.type='MemberExpression'][left.property.name='href'][left.object.type='MemberExpression'][left.object.property.name='location']",
    message,
  },
  {
    // location.href = "..."
    selector:
      "AssignmentExpression[left.type='MemberExpression'][left.property.name='href'][left.object.type='Identifier'][left.object.name='location']",
    message,
  },
  {
    // window.location = "..."
    selector:
      "AssignmentExpression[left.type='MemberExpression'][left.property.name='location'][left.object.type='Identifier'][left.object.name=/^(window|document|globalThis|self)$/]",
    message,
  },
  {
    // window.location.assign("...") / window.location.replace("...")
    selector:
      "CallExpression[callee.type='MemberExpression'][callee.property.name=/^(assign|replace)$/][callee.object.type='MemberExpression'][callee.object.property.name='location']",
    message,
  },
  {
    // location.assign("...") / location.replace("...")
    selector:
      "CallExpression[callee.type='MemberExpression'][callee.property.name=/^(assign|replace)$/][callee.object.type='Identifier'][callee.object.name='location']",
    message,
  },
];
