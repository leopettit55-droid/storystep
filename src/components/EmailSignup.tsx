/** The "Get new tours by email" page is web-only, so it's never offered elsewhere. */
export function emailAlreadyAsked(): boolean {
  return true;
}

export function emailSignupOpen(): boolean {
  return false;
}

export default function EmailSignup(_props: { onTap?: () => void; onDone: () => void }) {
  return null;
}
