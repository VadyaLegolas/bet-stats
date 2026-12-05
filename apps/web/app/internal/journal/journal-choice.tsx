export function JournalChoice({ name, value, label, checked, disabled = false, describedBy, onChange }: {
  name: string; value: string; label: string; checked: boolean; disabled?: boolean; describedBy?: string | undefined; onChange: () => void;
}) {
  return (
    <label className="journal-choice">
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} aria-describedby={describedBy} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}
