/**
 * An email address or a phone number as the thing a phone does with it: a
 * tap writes or calls. On a laptop the same links open the mail client or
 * nothing at all, which is what they did as plain text. A missing value
 * shows what the caller passes: the placeholder of the dictionary
 * (`common.none`), or nothing.
 */
export function ContactLink({ email, phone, none, className = "" }: { email?: string | null; phone?: string | null; /** What a missing value shows: the dictionary's placeholder, or nothing. */ none: string; className?: string }) {
  const base = "font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center " + className;
  if (email) {
    return (
      // A long address breaks where it must on a narrow phone rather than run off the screen.
      <a href={`mailto:${email}`} className={base + " max-w-full break-all"}>
        {email}
      </a>
    );
  }
  if (phone) {
    return (
      <a href={`tel:${phone.replace(/[\s.]/g, "")}`} className={base}>
        {phone}
      </a>
    );
  }
  return <>{none}</>;
}
