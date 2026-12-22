import { ArrowRight, BellRing } from 'lucide-react';
import { Link } from 'react-router-dom';

import { getRoleLabel } from '../../lib/permissions';

import type { DashboardSummary, OperationalTaskType } from '@unithor/shared';

interface OperationalInboxProps {
  inbox: DashboardSummary['operationalInbox'];
}

const taskActions: Record<OperationalTaskType, string> = {
  work_order_approval: 'Revisar',
  warehouse_delivery: 'Despachar',
  assigned_work_order: 'Abrir OT',
  payment_verification: 'Verificar',
  quotation_follow_up: 'Gestionar',
  stock_alert: 'Revisar stock',
  fleet_document_expiring: 'Ver flota',
};

const countLabels: Array<{
  key: keyof DashboardSummary['operationalInbox']['counts'];
  label: string;
}> = [
  { key: 'approvals', label: 'Por aprobar' },
  { key: 'warehouseDeliveries', label: 'Por entregar' },
  { key: 'assignedWorkOrders', label: 'OT asignadas' },
  { key: 'paymentVerifications', label: 'Abonos por verificar' },
  { key: 'quotationFollowUps', label: 'COT sin OT' },
  { key: 'stockAlerts', label: 'Stock crítico' },
  { key: 'fleetDocumentAlerts', label: 'Docs de flota' },
];

const formatTaskDate = (value: string): string =>
  new Intl.DateTimeFormat('es-CL', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));

export const OperationalInbox = ({ inbox }: OperationalInboxProps) => {
  const visibleCounts = countLabels.filter(({ key }) => inbox.counts[key] > 0);

  return (
    <section className="dashboard-panel dashboard-inbox" aria-labelledby="operational-inbox-title">
      <div className="dashboard-panel-heading">
        <h2 id="operational-inbox-title"><BellRing aria-hidden="true" />Tu bandeja operativa</h2>
        <span className="sr-only">{inbox.total} prioridades para {getRoleLabel(inbox.role)}</span>
        {visibleCounts.length > 0 && (
          <div className="dashboard-counts">
            {visibleCounts.map(({ key, label }) => <span key={key}>{inbox.counts[key]} {label}</span>)}
          </div>
        )}
      </div>

      {inbox.items.length === 0 ? <p>Todo al día por ahora</p> : (
        <div className="dashboard-tasks" tabIndex={0} role="region" aria-label="Bandeja operativa">
          {inbox.items.map((task) => (
            <Link key={task.id} to={task.href} className="dashboard-inbox-task">
              <span>
                {task.priority === 'high' && <span className="dashboard-urgent" title="Prioridad alta" />}
                {task.title}
                <small>{task.description} · {formatTaskDate(task.createdAt)}</small>
              </span>
              <span>{taskActions[task.type]} <ArrowRight aria-hidden="true" /></span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
};

export default OperationalInbox;
