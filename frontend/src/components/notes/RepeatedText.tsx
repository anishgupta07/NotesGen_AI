export function RepeatedText({ text }: { text: string }) {
  return (
    <details className="my-3 rounded-xl border hairline bg-[var(--bg-subtle)] p-3 text-sm text-[var(--text-body)]">
      <summary className="cursor-pointer font-medium text-[var(--text-primary)]">
        Repetitive text hidden · View original
      </summary>
      <p className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap leading-relaxed">{text}</p>
    </details>
  );
}
