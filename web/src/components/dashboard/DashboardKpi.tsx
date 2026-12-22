import { Link } from 'react-router-dom';

import type { LucideIcon } from 'lucide-react';

interface Props {
  title: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  testId: string;
  to?: string | false;
}

/** Same metric typography and spacing for each role's workspace. */
export default function DashboardKpi({ title, value, detail, icon: Icon, testId, to }: Props) {
  // Reduce only long figures, based on the width of this tile.
  const figureSize = value.length >= 8 ? `clamp(12px, ${128 / value.length}cqi, 20px)` : undefined;
  return <>
    <span className="dashboard-kpi-icon"><Icon strokeWidth={1.7} aria-hidden="true" /></span>
    <p className="dashboard-kpi-label">{to ? <Link to={to} aria-label={`${title} · ${value}`}>{title}</Link> : title}</p>
    <p className="dashboard-kpi-value" data-testid={testId} style={{ fontSize: figureSize }}>{value}</p>
    <p className="dashboard-kpi-detail">{detail}</p>
  </>;
}
