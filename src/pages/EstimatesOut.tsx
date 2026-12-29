import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { CalendarClock, ChevronRight, Clock, MailQuestion, MessageCircleReply, RefreshCw, Send } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { MobilePageWrapper } from '@/components/ui/mobile-page-wrapper';
import { BrandedLoader } from '@/components/ui/branded-loader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import { EntityFilterBar } from '@/components/filters/EntityFilterBar';
import type { FilterFieldDef, FilterValues } from '@/components/filters/filterTypes';
import { useHistoryState } from '@/hooks/useHistoryState';
import { useDbFeatureFlag } from '@/hooks/useDbFeatureFlag';
import { useEstimatesOut } from '@/hooks/useEstimatesOut';
import { useRoles } from '@/contexts/RoleContext';
import { ordinalWord, outsideRecipients, senderName } from '@/utils/estimateSends';
import { describeDue } from '@/utils/leadAttention';
import {
  DEFAULT_OUT_FILTERS,
  daysLabel,
  distinctValues,
  filterEstimatesOut,
  summarizeEstimatesOut,
  type EstimateOutJob,
  type OutFilters,
  type OutSort,
  type OutView,
} from '@/utils/estimatesOut';
import { cn } from '@/lib/utils';

const day = (iso: string) => format(new Date(iso), 'MMM d, yyyy');
const PAGE = 50;

/**
 * Estimates out (Rule 56): the one place to see every estimate that has gone out and has no answer
 * yet. One row per job at Estimating, with its CURRENT send (the newest one not set aside), how many
 * times it went out and how long ago. Jobs with no lead and jobs not won are here like any other.
 *
 * It only shows. It moves no stage, closes nothing and sets no follow-up (Rule 44): a job leaves the
 * list when its status changes on Matt's tracker. Behind the `estimates_out` flag.
 */
export default function EstimatesOut() {
  const navigate = useNavigate();
  const { isAdmin, isManager, loading: rolesLoading } = useRoles();
  const allowed = isAdmin || isManager;
  const { enabled: flagOn, isLoading: flagLoading } = useDbFeatureFlag('estimates_out', { ask: allowed });
  const { data, isLoading, isError, refetch, isFetching } = useEstimatesOut(allowed && flagOn);

  const [view, setView] = useHistoryState<OutView>('estimatesOut.view', 'out');
  const [filters, setFilters] = useHistoryState<OutFilters>('estimatesOut.filters', () => ({ ...DEFAULT_OUT_FILTERS }));
  const [sort, setSort] = useHistoryState<OutSort>('estimatesOut.sort', 'longest');
  const [shown, setShown] = useHistoryState('estimatesOut.shown', PAGE);

  const jobs = data?.jobs;
  const counts = useMemo(() => summarizeEstimatesOut(jobs), [jobs]);
  const rows = useMemo(() => filterEstimatesOut(jobs, view, filters, sort), [jobs, view, filters, sort]);
  const quietDays = data?.quiet_after_days ?? 14;

  const fields: FilterFieldDef[] = useMemo(() => [
    { kind: 'search', key: 'searchText', placeholder: 'Search job, client, file or address...' },
    {
      kind: 'multiSelect', key: 'clientName', label: 'Client', searchable: true, searchPlaceholder: 'Search clients...',
      options: distinctValues(jobs, (j) => j.client_name).map((c) => ({ value: c, label: c })),
    },
    {
      kind: 'multiSelect', key: 'sentBy', label: 'Sent by',
      options: distinctValues(jobs, (j) => j.sent_by).map((m) => ({ value: m, label: senderName(m) })),
    },
  ], [jobs]);

  if (rolesLoading || (allowed && flagLoading)) return <BrandedLoader message="Loading..." />;
  if (!allowed || !flagOn) {
    return (
      <MobilePageWrapper>
        <PageHeader icon={Send} title="Estimates out" />
        <Card><CardContent className="p-4 text-sm text-muted-foreground">This page is not turned on for your account.</CardContent></Card>
      </MobilePageWrapper>
    );
  }
  // The loader only while there is nothing to show yet; a refresh keeps the list on screen.
  if (isLoading && !data) return <BrandedLoader message="Loading estimates out..." />;

  const refresh = () => { void refetch(); };
  const openJob = (job: EstimateOutJob) => navigate(`/projects/${job.project_id}/estimates`);
  const pickView = (next: OutView) => { setView(view === next ? 'out' : next); setShown(PAGE); };

  const tiles: { key: OutView; label: string; value: number; icon: typeof Send; tone: string; title: string }[] = [
    { key: 'out', label: 'Out', value: counts.out, icon: Send, tone: 'text-primary', title: 'Jobs at Estimating with a proposal sent' },
    { key: 'quiet', label: `Quiet ${quietDays} days or more`, value: counts.quiet, icon: Clock, tone: 'text-warning', title: `Nothing sent and nothing logged for ${quietDays} days or more` },
    { key: 'due', label: 'Follow-up due', value: counts.due, icon: CalendarClock, tone: 'text-destructive', title: 'A next step that is overdue or due today' },
    { key: 'heard', label: 'Heard from since', value: counts.heard, icon: MessageCircleReply, tone: 'text-primary', title: 'A reply, call or meeting logged after the current send' },
    { key: 'no_send', label: 'No send on record', value: counts.noSend, icon: MailQuestion, tone: 'text-muted-foreground', title: 'Jobs at Estimating with no proposal on record' },
  ];

  const visible = rows.slice(0, shown);
  const noSendView = view === 'no_send';

  return (
    <MobilePageWrapper>
      <PageHeader
        icon={Send}
        title="Estimates out"
        description={`Jobs at Estimating, by when the proposal last went out · ${counts.out} out`}
        actions={
          <Button variant="ghost" size="sm" onClick={refresh} disabled={isFetching}>
            <RefreshCw className={cn('mr-1 h-3 w-3', isFetching && 'animate-spin')} />
            Refresh
          </Button>
        }
        mobileActions={[{ label: isFetching ? 'Refreshing...' : 'Refresh', icon: RefreshCw, onClick: refresh, disabled: isFetching }]}
      />

      <div className="space-y-2">
        {/* Counts, never dollars. Tap a tile to see those jobs; tap it again to go back to everything out. */}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 sm:gap-2 lg:grid-cols-5">
          {tiles.map((t, i) => {
            const Icon = t.icon;
            const active = view === t.key;
            return (
              <button
                key={t.key}
                type="button"
                title={t.title}
                aria-pressed={active}
                onClick={() => pickView(t.key)}
                className={cn(
                  'min-h-[56px] rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/50',
                  // five tiles in two columns on a phone: the last one takes the full row
                  i === tiles.length - 1 && tiles.length % 2 === 1 && 'col-span-2 sm:col-span-1',
                  active && 'border-primary ring-1 ring-primary/40',
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon className={cn('h-4 w-4 shrink-0', t.value > 0 ? t.tone : 'text-muted-foreground')} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-xs text-muted-foreground">{t.label}</p>
                    <p className="text-xl font-bold tabular-nums">{t.value}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <EntityFilterBar
          entityName="Estimates out"
          fields={fields}
          values={filters as unknown as FilterValues}
          onChange={(patch) => { setFilters({ ...filters, ...(patch as Partial<OutFilters>) }); setShown(PAGE); }}
          onClearAll={() => { setFilters({ ...DEFAULT_OUT_FILTERS }); setShown(PAGE); }}
          resultCount={rows.length}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {rows.length} {rows.length === 1 ? 'job' : 'jobs'}
            {noSendView ? ' with no send on record' : view === 'quiet' ? ' quiet' : view === 'heard' ? ' heard from since the send' : view === 'due' ? ' with a follow-up due' : ' out'}
            {data?.as_of ? ` · as of ${format(new Date(data.as_of), 'h:mm a')}` : ''}
          </p>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Order
            <NativeSelect
              aria-label="Order"
              value={sort}
              onValueChange={(v) => setSort(v as OutSort)}
              className="h-9 w-auto min-w-[11rem]"
            >
              <option value="longest">{noSendView ? 'Newest job first' : 'Longest out first'}</option>
              <option value="newest">{noSendView ? 'Oldest job first' : 'Most recently sent first'}</option>
              <option value="due">Follow-up due first</option>
              <option value="job">Job number</option>
            </NativeSelect>
          </label>
        </div>

        {isError && !data ? (
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <p className="text-sm">Could not load the list.</p>
              <Button size="sm" variant="outline" onClick={refresh}>Try again</Button>
            </CardContent>
          </Card>
        ) : rows.length === 0 ? (
          <Card>
            <CardContent className="p-4 text-sm text-muted-foreground">
              {noSendView ? 'Every job at Estimating has a send on record.'
                : view === 'out' && counts.out === 0 ? 'No job at Estimating has a send on record yet.'
                : 'Nothing matches.'}
            </CardContent>
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,2.2fr)_minmax(0,1.6fr)_11rem] gap-x-4 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground md:grid">
              <span>Job</span>
              <span>{noSendView ? 'On record' : 'Current send'}</span>
              <span>{noSendView ? 'Next step' : 'Sent to, and next step'}</span>
              <span className="text-right">{noSendView ? 'Job added' : 'Out'}</span>
            </div>
            <ul aria-label={noSendView ? 'Jobs with no send on record' : 'Estimates out'} className="divide-y">
              {visible.map((job) => <OutRow key={job.project_id} job={job} onOpen={() => openJob(job)} />)}
            </ul>
          </Card>
        )}

        {rows.length > shown && (
          <div className="flex justify-center">
            <Button variant="outline" size="sm" className="min-h-[44px]" onClick={() => setShown(shown + PAGE)}>
              Show {Math.min(PAGE, rows.length - shown)} more
            </Button>
          </div>
        )}

        {/* The other half of "every job at Estimating": kept closed until asked for. */}
        {!noSendView && counts.noSend > 0 && (
          <button
            type="button"
            onClick={() => pickView('no_send')}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-left text-sm text-muted-foreground hover:bg-accent/50"
          >
            <span>{counts.noSend} more {counts.noSend === 1 ? 'job' : 'jobs'} at Estimating with no send on record</span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        )}
      </div>
    </MobilePageWrapper>
  );
}

function OutRow({ job, onOpen }: { job: EstimateOutJob; onOpen: () => void }) {
  const recipients = outsideRecipients({ to_addresses: job.to ?? [], cc_addresses: job.cc ?? [] });
  const sent = !!job.sent_at;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="grid min-h-[56px] w-full grid-cols-1 gap-x-4 gap-y-1 px-3 py-3 text-left hover:bg-accent/50 md:grid-cols-[minmax(0,2.2fr)_minmax(0,2.2fr)_minmax(0,1.6fr)_11rem] md:items-center"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">
            <span className="tabular-nums">{job.project_number}</span> {job.project_name}
          </p>
          <p className="truncate text-xs text-muted-foreground">{job.client_name || 'No client'}</p>
        </div>

        <div className="min-w-0">
          {sent ? (
            <>
              <p className="truncate text-sm">
                Sent {day(job.sent_at!)} by {senderName(job.sent_by ?? '')}
                {job.sends > 1 ? ` · ${ordinalWord(job.sends)} send` : ''}
              </p>
              {job.files.length > 0 && <p className="truncate text-xs text-muted-foreground">{job.files.join(', ')}</p>}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No send on record</p>
          )}
        </div>

        <div className="min-w-0 text-xs text-muted-foreground">
          {sent ? (
            <p className="truncate">
              {recipients.length > 0 ? `To ${recipients.slice(0, 2).join(', ')}${recipients.length > 2 ? ` and ${recipients.length - 2} more` : ''}` : ''}
            </p>
          ) : null}
          {job.lead && <p className="truncate">Lead: {job.lead.name}</p>}
          <NextStepLine job={job} />
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 md:justify-end">
          {sent ? (
            <>
              <span className="text-sm font-medium tabular-nums">{daysLabel(job.days_out)}{(job.days_out ?? 0) > 0 ? ' out' : ''}</span>
              {job.heard_at && <Badge variant="outline" className="font-normal">Heard {format(new Date(job.heard_at), 'MMM d')}</Badge>}
              {job.quiet && <Badge variant="outline" className="border-amber-300 font-normal text-amber-700">Quiet</Badge>}
            </>
          ) : (
            <span className="text-xs text-muted-foreground tabular-nums">{day(job.job_created_at)}</span>
          )}
          <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground md:ml-0" aria-hidden="true" />
        </div>
      </button>
    </li>
  );
}

/** Who follows it up and when. Says so plainly when nobody is down for it. */
function NextStepLine({ job }: { job: EstimateOutJob }) {
  const step = job.next_step;
  if (!step) return job.sent_at ? <p className="truncate">No next step</p> : null;
  const due = describeDue(step.due);
  return (
    <p className={cn('truncate', step.state === 'overdue' && 'font-medium text-destructive', step.state === 'due_today' && 'font-medium text-primary')}>
      Next: {step.text || 'Follow up'}
      {due ? ` · ${due}` : ''}
      {step.owner_name ? ` · ${step.owner_name.split(' ')[0]}` : ''}
      {step.on === 'lead' ? ' (on the lead)' : ''}
    </p>
  );
}
