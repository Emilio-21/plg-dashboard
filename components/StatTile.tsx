interface Props {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: 'pos' | 'neg' | '';
}

export default function StatTile({ label, value, sub, tone }: Props) {
  return (
    <div className="stat">
      <span className="l">{label}</span>
      <div className="v">{value}</div>
      {sub != null && <span className={`d ${tone || ''}`}>{sub}</span>}
    </div>
  );
}
