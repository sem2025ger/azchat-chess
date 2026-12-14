// Owner 14.12.2026: under the General chat motto, a quiet DACH line with inline SVG flags.
// Always German (country names are the community's identity, not UI copy). Inline SVG, never emoji:
// emoji flags render as "DE/AT/CH" letters on Windows.
const COUNTRIES = [
  {
    code: 'de', name: 'Deutschland', width: 18,
    flag: <><rect width="18" height="4" fill="#000" /><rect y="4" width="18" height="4" fill="#DD0000" /><rect y="8" width="18" height="4" fill="#FFCE00" /></>,
  },
  {
    code: 'at', name: 'Österreich', width: 18,
    flag: <><rect width="18" height="12" fill="#C8102E" /><rect y="4" width="18" height="4" fill="#fff" /></>,
  },
  {
    code: 'ch', name: 'Schweiz', width: 12,
    flag: <><rect width="12" height="12" fill="#DA291C" /><rect x="5" y="2.5" width="2" height="7" fill="#fff" /><rect x="2.5" y="5" width="7" height="2" fill="#fff" /></>,
  },
] as const;

export default function DachLine() {
  return (
    <ul className="st2-dach" lang="de">
      {COUNTRIES.map(country => (
        <li key={country.code} className="st2-dach-item">
          <svg className="st2-dach-flag" width={country.width} height="12" viewBox={`0 0 ${country.width} 12`} aria-hidden="true" focusable="false">{country.flag}</svg>
          <span>{country.name}</span>
        </li>
      ))}
    </ul>
  );
}
