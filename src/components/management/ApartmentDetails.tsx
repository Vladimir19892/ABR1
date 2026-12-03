import { useState } from 'react';
import { ArrowLeft, CreditCard, Edit3 } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { OccupancyStatus } from '../../types/abr1';
import { Modal } from '../common/Modal';
import { ServiceDeskStatusLabel } from '../common/StatusLabel';
import { getCurrentPeriodKey } from '../../utils/formatters';

const OCCUPANCY_OPTIONS: OccupancyStatus[] = [
  'Проживает собственник',
  'Сдана в аренду',
  'Свободна',
];

const PAYMENT_METHODS = ['Банковский перевод', 'Наличные'] as const;

export function ApartmentDetails() {
  const {
    apartments,
    selectedAdminApartmentId,
    transactions,
    people,
    serviceDeskRequests,
    hasServiceDeskAccess,
    documents,
    setManagementRoute,
    setSelectedRequestId,
    updateApartmentOccupancy,
    recordPayment,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatDate,
    formatDateTime,
    formatMonthYear,
    formatNumber,
    tDomain,
    localizeTx,
    localizeDoc,
  } = useTranslation();

  const apt = apartments.find((a) => a.id === selectedAdminApartmentId) ?? apartments[0];

  const [tab, setTab] = useState<'overview' | 'finance' | 'people' | 'requests' | 'docs'>('overview');
  const [editOccOpen, setEditOccOpen] = useState(false);
  const [occValue, setOccValue] = useState<OccupancyStatus>(apt.occupancy);
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('2400');
  const [payMethod, setPayMethod] = useState('Банковский перевод');

  const aptTxs = transactions.filter((item) => item.apartmentId === apt.id);
  const aptPeople = people.filter((p) => p.apartments.includes(apt.id));
  const aptReqs = hasServiceDeskAccess
    ? serviceDeskRequests.filter((r) => r.apartmentId === apt.id)
    : [];
  const aptDocs = documents.filter(
    (d) => d.visibility === 'Все жильцы' || d.visibility === 'Собственники' || d.visibility === `Блок ${apt.block}`
  );

  // Build chronological running balance for Financial History
  const ledgerRows = (() => {
    const sorted = [...aptTxs].reverse();
    let running = 0;
    return sorted
      .map((tx) => {
        if (tx.kind === 'payment') {
          running -= tx.amount;
        } else {
          running += tx.amount;
        }
        return { ...tx, runningBalance: running };
      })
      .reverse();
  })();

  const yearFormatted = formatNumber(2026, { useGrouping: false });
  const residentDisplay =
    apt.tenantName === 'Пустует'
      ? tDomain('occupancy', 'Свободна')
      : apt.tenantName === 'Собственник'
      ? t.common.owner
      : apt.tenantName;

  return (
    <div className="space-y-5 min-w-0">
      <button
        type="button"
        onClick={() => setManagementRoute('apartments')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.management.aptDetails.backToList}
      </button>

      {/* Header & Financial Summary Strip */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
          <div className="min-w-0">
            <div className="text-xs text-on-surface-muted tabular-nums">
              {format(t.management.aptDetails.metaLine, {
                block: apt.block,
                floor: formatNumber(apt.floor),
                layout: apt.layout,
              })}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-primary mt-0.5 tabular-nums break-words">
              {format(t.management.aptDetails.titleLine, { apt: apt.id, owner: apt.ownerName })}
            </h1>
            <p className="text-xs text-on-surface-muted mt-0.5">
              {format(t.management.aptDetails.statusLine, {
                status: tDomain('occupancy', apt.occupancy),
              })}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setOccValue(apt.occupancy);
                setEditOccOpen(true);
              }}
              className="px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              {t.management.aptDetails.occupancyBtn}
            </button>
            <button
              type="button"
              onClick={() => setPayOpen(true)}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              {t.management.aptDetails.recordPaymentBtn}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-outline min-w-0">
          <div>
            <div className="text-xs text-on-surface-muted">{t.management.aptDetails.tariffLabel}</div>
            <div className="text-base font-bold text-primary mt-0.5 tabular-nums">
              <bdi dir="ltr">{formatMoney(apt.monthlyAidat)}</bdi>
            </div>
          </div>
          <div>
            <div className="text-xs text-on-surface-muted">
              {format(t.management.aptDetails.chargedLabel, { year: yearFormatted })}
            </div>
            <div className="text-base font-bold text-primary mt-0.5 tabular-nums">
              <bdi dir="ltr">{formatMoney(apt.charged2026)}</bdi>
            </div>
          </div>
          <div>
            <div className="text-xs text-on-surface-muted">
              {format(t.management.aptDetails.paidLabel, { year: yearFormatted })}
            </div>
            <div className="text-base font-bold text-success mt-0.5 tabular-nums">
              <bdi dir="ltr">{formatMoney(apt.paid2026)}</bdi>
            </div>
          </div>
          <div>
            <div className="text-xs text-on-surface-muted">{t.management.aptDetails.balanceLabel}</div>
            <div
              className={`text-base font-bold mt-0.5 tabular-nums ${
                apt.balance > 0 ? 'text-danger' : apt.balance < 0 ? 'text-accent' : 'text-success'
              }`}
            >
              <bdi dir="ltr">{formatMoney(apt.balance)}</bdi>
            </div>
          </div>
        </div>
      </div>

      {/* 5 Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'overview', label: t.management.aptDetails.tabs.overview },
            { id: 'finance', label: t.management.aptDetails.tabs.finance },
            { id: 'people', label: t.management.aptDetails.tabs.people },
            {
              id: 'requests',
              label: format(t.management.aptDetails.tabs.requests, { count: formatNumber(aptReqs.length) }),
            },
            { id: 'docs', label: t.management.aptDetails.tabs.docs },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === item.id
                ? 'bg-primary text-on-primary'
                : 'bg-surface-card border border-outline text-on-surface-muted hover:text-primary'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="bg-surface-card border border-outline rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <div className="text-on-surface-muted">{t.management.aptDetails.ownerLabel}</div>
            <div className="font-bold text-primary text-sm mt-0.5">{apt.ownerName}</div>
          </div>
          <div>
            <div className="text-on-surface-muted">{t.management.aptDetails.residentLabel}</div>
            <div className="font-bold text-primary text-sm mt-0.5">{residentDisplay}</div>
          </div>
          <div>
            <div className="text-on-surface-muted">{t.management.aptDetails.paidThroughLabel}</div>
            <div className="font-semibold text-primary mt-0.5 tabular-nums">
              {formatDate(apt.paidThrough)}
            </div>
          </div>
          <div>
            <div className="text-on-surface-muted">{t.management.aptDetails.nextChargeLabel}</div>
            <div className="font-semibold text-primary mt-0.5 tabular-nums">
              {formatDate(apt.nextPaymentDate)}
            </div>
          </div>
        </div>
      )}

      {tab === 'finance' && (
        <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden">
          {ledgerRows.length === 0 ? (
            <div className="p-6 text-center text-xs text-on-surface-muted">
              {format(t.management.aptDetails.noLedgerRows, { apt: apt.id })}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-surface text-on-surface-muted border-b border-outline">
                    <th className="py-3 px-4 text-start font-semibold">{t.management.aptDetails.colDate}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t.management.aptDetails.colOperation}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t.management.aptDetails.colMethod}</th>
                    <th className="py-3 px-4 text-end font-semibold">{t.management.aptDetails.colAmount}</th>
                    <th className="py-3 px-4 text-end font-semibold">
                      {t.management.aptDetails.colRunningBalance}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {ledgerRows.map((row) => {
                    const rowLoc = localizeTx(row);
                    return (
                      <tr key={row.id}>
                        <td className="py-3 px-4 tabular-nums text-on-surface-muted">
                          {formatDate(row.date)}
                        </td>
                        <td className="py-3 px-4 font-semibold text-primary">{rowLoc.title}</td>
                        <td className="py-3 px-4 text-on-surface-muted">{rowLoc.method}</td>
                        <td
                          className={`py-3 px-4 text-end font-bold tabular-nums ${
                            row.kind === 'payment' ? 'text-success' : 'text-primary'
                          }`}
                        >
                          <bdi dir="ltr">
                            {formatMoney(row.kind === 'payment' ? row.amount : -row.amount, { signed: true })}
                          </bdi>
                        </td>
                        <td className="py-3 px-4 text-end font-mono tabular-nums text-on-surface">
                          <bdi dir="ltr">{formatMoney(row.runningBalance)}</bdi>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'people' && (
        <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0">
          {aptPeople.length === 0 ? (
            <div className="p-5 text-xs text-on-surface-muted">
              {t.management.aptDetails.primaryOwnerFallback}{' '}
              <span className="font-bold text-primary">{apt.ownerName}</span> (
              {tDomain('occupancy', apt.occupancy)})
            </div>
          ) : (
            aptPeople.map((p) => {
              const roleLabel =
                p.apartments.length > 1 && p.role === 'owner'
                  ? format(t.domain.personRoleMultiOwner, { count: formatNumber(p.apartments.length) })
                  : tDomain('personRole', p.role);
              return (
                <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs min-w-0">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-primary text-sm break-words">{p.fullName}</div>
                    <div className="text-on-surface-muted mt-0.5 break-all">
                      {roleLabel} · <bdi dir="ltr">{p.phone}</bdi> · <bdi dir="ltr">{p.email}</bdi>
                    </div>
                  </div>
                  <span className="font-semibold text-accent shrink-0">{tDomain('personStatus', p.status)}</span>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'requests' && (
        <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0">
          {!hasServiceDeskAccess ? (
            <div className="p-6 text-center text-xs text-on-surface-muted">
              {t.serviceDesk.management.noDeskAccessBody}
            </div>
          ) : aptReqs.length === 0 ? (
            <div className="p-6 text-center text-xs text-on-surface-muted">
              {format(t.management.aptDetails.noRequests, { apt: apt.id })}
            </div>
          ) : (
            aptReqs.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setSelectedRequestId(r.id);
                  setManagementRoute('maintenance-details');
                }}
                className="w-full p-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-start hover:bg-surface/60 cursor-pointer min-w-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-mono text-on-surface-muted tabular-nums">
                    <bdi dir="ltr">{r.requestCode}</bdi> · {formatDateTime(r.createdAt)}
                  </div>
                  <div className="text-sm font-bold text-primary mt-0.5 break-words">{r.title}</div>
                </div>
                <ServiceDeskStatusLabel status={r.status} />
              </button>
            ))
          )}
        </div>
      )}

      {tab === 'docs' && (
        <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0">
          {aptDocs.map((d) => {
            const dLoc = localizeDoc(d);
            return (
              <div key={d.id} className="p-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs min-w-0">
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-primary break-words">{dLoc.title}</div>
                  <div className="text-on-surface-muted mt-0.5">
                    {dLoc.category} · {formatDate(d.date)} · {dLoc.visibility}
                  </div>
                </div>
                <span className="font-mono text-on-surface-muted shrink-0">{d.format}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Occupancy Modal */}
      <Modal
        open={editOccOpen}
        onClose={() => setEditOccOpen(false)}
        title={format(t.management.aptDetails.occModalTitle, { apt: apt.id })}
      >
        <div className="space-y-4">
          <select
            value={occValue}
            onChange={(e) => setOccValue(e.target.value as OccupancyStatus)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
          >
            {OCCUPANCY_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {tDomain('occupancy', opt)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              updateApartmentOccupancy(apt.id, occValue);
              setEditOccOpen(false);
            }}
            className="w-full py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.management.aptDetails.saveStatusBtn}
          </button>
        </div>
      </Modal>

      {/* Quick Record Payment Modal */}
      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title={format(t.management.aptDetails.payModalTitle, { apt: apt.id })}
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.aptDetails.amountTryLabel}
            </label>
            <input
              type="number"
              dir="ltr"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums text-start"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.aptDetails.payMethodLabel}
            </label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {tDomain('paymentMethod', m)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              const amt = Number(payAmount);
              if (!amt || amt <= 0) return;
              const currentPeriodKey = getCurrentPeriodKey();
              recordPayment({
                apartmentId: apt.id,
                amount: amt,
                method: payMethod,
                periodKey: currentPeriodKey,
                periodLabel: formatMonthYear(currentPeriodKey),
              });
              setPayOpen(false);
            }}
            className="w-full py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.management.aptDetails.creditPaymentBtn}
          </button>
        </div>
      </Modal>
    </div>
  );
}
