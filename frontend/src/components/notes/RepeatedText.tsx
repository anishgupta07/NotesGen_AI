export function RepeatedText({ text }: { text: string }) {
  return (
    <details className="my-3 rounded-xl border border-[var(--ng-border)] p-3 text-sm text-[var(--ng-muted)]">
      <summary className="cursor-pointer font-medium">Repetitive text hidden · View original</summary>
      <p className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap leading-6">{text}</p>
    </details>
  );
}
