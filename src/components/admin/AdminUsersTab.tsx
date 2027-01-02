import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Laptop,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import type { UserProfile } from '../../types';
import { deleteUserProfile, fetchAllUsersForAdmin } from '../../lib/adminOps';
import {
  formatLastSeenFr,
  formatStudyDuration,
  timestampToMs,
} from '../../lib/deviceTelemetry';
import { logAdminAction, type AdminActor } from '../../lib/securityOps';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import { ConfirmDialog } from '../ConfirmDialog';
import { TriSpinLoader } from '../MicroMotions';

interface AdminUsersTabProps {
  actor: AdminActor;
}

type UserFilter = 'all' | 'active' | 'inactive';

function isUserActiveToday(u: UserProfile): boolean {
  const ms = timestampToMs(u.lastActiveAt || u.updatedAt);
  if (!ms) return false;
  return Date.now() - ms < 24 * 60 * 60 * 1000;
}

function hasAnyUsage(u: UserProfile): boolean {
  return (
    (u.totalTimeSec || 0) >= 30 ||
    u.completedLessonIds.length > 0 ||
    (u.quizCount || 0) > 0
  );
}

function DeviceIcon({ label }: { label: string }) {
  const isMobile = /android|iphone|ipad/i.test(label);
  return isMobile ? (
    <Smartphone className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
  ) : (
    <Laptop className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
  );
}

export const AdminUsersTab: React.FC<AdminUsersTabProps> = ({ actor }) => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<UserFilter>('all');
  const [search, setSearch] = useState('');
  const [userToDelete, setUserToDelete] = useState<UserProfile | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchAllUsersForAdmin();
      // Sort most recently active first, then by total study time
      list.sort((a, b) => {
        const msA = timestampToMs(a.lastActiveAt || a.updatedAt) || 0;
        const msB = timestampToMs(b.lastActiveAt || b.updatedAt) || 0;
        if (msB !== msA) return msB - msA;
        return (b.totalTimeSec || 0) - (a.totalTimeSec || 0);
      });
      setUsers(list);
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const stats = useMemo(() => {
    const total = users.length;
    const activeToday = users.filter(isUserActiveToday).length;
    const activeOverall = users.filter(hasAnyUsage).length;
    const inactive = total - activeOverall;
    const totalSec = users.reduce((sum, u) => sum + (u.totalTimeSec || 0), 0);
    const avgSec = total > 0 ? Math.round(totalSec / total) : 0;
    return { total, activeToday, activeOverall, inactive, avgSec };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === 'active' && !hasAnyUsage(u)) return false;
      if (filter === 'inactive' && hasAnyUsage(u)) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.lastDevice || '').toLowerCase().includes(q) ||
        u.track.toLowerCase().includes(q)
      );
    });
  }, [users, filter, search]);

  const executeDeleteUser = async () => {
    if (!userToDelete) return;
    const target = userToDelete;
    setUserToDelete(null);
    setBusy(true);
    setNotice(null);
    try {
      await deleteUserProfile(target.userId);
      void logAdminAction(actor, {
        action: 'delete_user',
        entityType: 'user',
        entityId: target.userId,
        summary: `Compte étudiant « ${target.displayName} » supprimé.`,
      });
      setUsers((prev) => prev.filter((u) => u.userId !== target.userId));
      setNotice({ type: 'ok', text: `Compte « ${target.displayName} » supprimé.` });
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            notice.type === 'ok'
              ? 'border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]'
              : 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Summary Liquid Glass Metrics */}
      <section className="liquid-sheet rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)]">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[var(--ink)] sm:text-lg">
                Étudiants inscrits
              </h2>
              <p className="text-xs text-[var(--subtle)]">
                Appareils utilisés et temps passé sur l’application
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadUsers()}
            aria-label="Actualiser les utilisateurs"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--outline)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
          <div className="liquid-group rounded-2xl p-3">
            <p className="font-editorial text-2xl font-bold leading-none text-[var(--ink)] tabular-nums">
              {stats.total}
            </p>
            <p className="mt-1.5 text-[11px] font-medium text-[var(--subtle)]">Inscrits</p>
          </div>
          <div className="liquid-group rounded-2xl p-3">
            <p className="font-editorial text-2xl font-bold leading-none text-[var(--success)] tabular-nums">
              {stats.activeToday}
            </p>
            <p className="mt-1.5 text-[11px] font-medium text-[var(--subtle)]">Aujourd’hui</p>
          </div>
          <div className="liquid-group rounded-2xl p-3">
            <p className="font-editorial text-xl font-bold leading-none text-[var(--primary)] tabular-nums sm:text-2xl">
              {formatStudyDuration(stats.avgSec)}
            </p>
            <p className="mt-1.5 text-[11px] font-medium text-[var(--subtle)]">Temps moyen</p>
          </div>
        </div>

        {/* Search & Filter */}
        <div className="mt-4 space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Chercher un nom, email ou appareil…"
              className="min-h-[44px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)] pl-10 pr-4 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
            />
          </div>

          <div className="flex gap-1.5">
            {(
              [
                { id: 'all', label: `Tous (${stats.total})` },
                { id: 'active', label: `Actifs (${stats.activeOverall})` },
                { id: 'inactive', label: `Sans activité (${stats.inactive})` },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={`min-h-[36px] flex-1 rounded-xl px-2.5 text-xs font-bold transition ${
                  filter === chip.id
                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                    : 'border border-[var(--outline-soft)] bg-[var(--surface)] text-[var(--muted)]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Users List */}
        <div className="mt-4 space-y-2.5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--subtle)]">
              <TriSpinLoader size={16} className="text-[var(--primary)]" />
              <span>Chargement des comptes…</span>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="liquid-group rounded-2xl px-4 py-8 text-center text-xs text-[var(--subtle)]">
              Aucun compte trouvé.
            </div>
          ) : (
            filteredUsers.map((u) => {
              const active = hasAnyUsage(u);
              const deviceList =
                u.devices && u.devices.length > 0
                  ? u.devices
                  : u.lastDevice
                  ? [u.lastDevice]
                  : [];
              const lastSeen = formatLastSeenFr(u.lastActiveAt || u.updatedAt);

              return (
                <div key={u.userId} className="liquid-group rounded-2xl p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#063226] text-xs font-bold text-[#F2D79A]">
                        {u.initials}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-[var(--ink)]">
                            {u.displayName}
                          </p>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                              lastSeen === 'En ligne'
                                ? 'bg-[var(--success-soft)] text-[var(--success)]'
                                : active
                                ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                                : 'bg-[var(--surface-variant)] text-[var(--subtle)]'
                            }`}
                          >
                            {lastSeen === 'En ligne'
                              ? 'En ligne'
                              : active
                              ? 'Inscrit · Actif'
                              : 'Inscrit · Inactif'}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--subtle)]">
                          {u.email || 'Compte Google'} · {u.track}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setUserToDelete(u)}
                      aria-label={`Supprimer ${u.displayName}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--danger-soft)] text-[var(--danger)] transition hover:opacity-90"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Device + Time + Progress Row */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--outline-soft)] pt-2.5 text-[11px]">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg)]/80 px-2 py-1 font-semibold text-[var(--ink)]">
                      <Clock className="h-3.5 w-3.5 text-[var(--gold-ink)] dark:text-[var(--gold)]" />
                      {formatStudyDuration(u.totalTimeSec)}
                    </span>

                    {deviceList.length > 0 ? (
                      deviceList.map((dev) => (
                        <span
                          key={dev}
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg)]/80 px-2 py-1 font-medium text-[var(--ink)]"
                        >
                          <DeviceIcon label={dev} />
                          <span>{dev}</span>
                        </span>
                      ))
                    ) : (
                      <span className="rounded-lg bg-[var(--bg)]/60 px-2 py-1 text-[var(--subtle)]">
                        Appareil non encore détecté
                      </span>
                    )}

                    <span className="ml-auto font-mono-num text-[var(--subtle)] tabular-nums">
                      {u.completedLessonIds.length} cours · {u.quizCount || 0} quiz · {lastSeen}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(userToDelete)}
        title="Supprimer ce compte ?"
        description={
          userToDelete ? (
            <p>
              Le compte{' '}
              <strong className="font-semibold text-[var(--ink)]">
                « {userToDelete.displayName} »
              </strong>{' '}
              sera supprimé de la liste des inscrits.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer"
        intent="destructive"
        onCancel={() => setUserToDelete(null)}
        onConfirm={() => void executeDeleteUser()}
      />
    </div>
  );
};
