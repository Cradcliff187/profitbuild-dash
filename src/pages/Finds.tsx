import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { Binoculars, CalendarClock, CheckCheck, ChevronRight, Inbox, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/page-header';
import { MobilePageWrapper } from '@/components/ui/mobile-page-wrapper';
import { BrandedLoader } from '@/components/ui/branded-loader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/native-select';
import { EntityFilterBar } from '@/components/filters/EntityFilterBar';
import type { FilterFieldDef, FilterValues } from '@/components/filters/filterTypes';
import { FindDetailSheet } from '@/components/finds/FindDetailSheet';
import { LaterForm, NoForm } from '@/components/finds/FindAnswerForms';
import { useHistoryState } from '@/hooks/useHistoryState';
import { useDbFeatureFlag } from '@/hooks/useDbFeatureFlag';
import { useAnswerFinds, useSalesFinds } from '@/hooks/useSalesFinds';
import { useRoles } from '@/contexts/RoleContext';
import {
  DEFAULT_FIND_FILTERS,
  KIND_HINTS,
  KIND_LABELS,
  NO_REASON_LABELS,
  STATE_LABELS,
  STRONG_SCORE,
  answerText,
  distinctSources,
  dueText,
  dueTone,
  filterFinds,
  foundText,
  nextFindId,
  scoreText,
  summarizeFinds,
  type FindAnswer,
  type FindFilters,
  type FindKind,
  type FindSort,
  type FindView,
  type SalesFind,
} from '@/utils/salesFinds';
import { cn } from '@/lib/utils';

const PAGE = 50;
// Pinned near the top, not centred: on a phone the keyboard covers the bottom half (Rule 50's lesson).
const TOP_DIALOG = 'top-[max(4vh,calc(env(safe-area-inset-top)+0.5rem))] translate-y-0 sm:top-[12vh] sm:max-w-md';
const ROW_GRID = 'md:grid md:grid-cols-[minmax(0,2.6fr)_minmax(0,1.5fr)_minmax(0,2.2fr)_10.5rem] md:items-center md:gap-x-4';

/** A find can be ticked for a no or a later unless it is already a lead. */
const canSelect = (f: SalesFind) => !(f.lead && !f.lead.deleted);

/**
 * Finds (Rule 58): everything the sales scout found, kept until a person answers it. The page rests
 * on every find that is waiting, whatever its score; a tile narrows it. A row opens the find in full,
 * with Yes, Later and No at the bottom; several can be ticked for one No or one Later.
 *
 * It decides nothing (Rule 44). A yes makes a lead, never a job. The only thing worked out by code is
 * "ran out" (a due date that has passed), and that is read from the database, not written.
 * Admin and manager only, behind the `sales_finds` flag.
 */
export default function Finds() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { isAdmin, isManager, loading: rolesLoading } = useRoles();
  const allowed = isAdmin || isManager;
  const { enabled: flagOn, isLoading: flagLoading } = useDbFeatureFlag('sales_finds', { ask: allowed });
  const { data, isLoading, isError, refetch, isFetching } = useSalesFinds(allowed && flagOn);
  const answerFinds = useAnswerFinds();

  const [view, setView] = useHistoryState<FindView>('finds.view', 'waiting');
  const [filters, setFilters] = useHistoryState<FindFilters>('finds.filters', () => ({ ...DEFAULT_FIND_FILTERS }));
  const [sort, setSort] = useHistoryState<FindSort>('finds.sort', 'due');
  const [shown, setShown] = useHistoryState('finds.shown', PAGE);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [bulk, setBulk] = useState<'no' | 'later' | null>(null);

  const finds = data?.finds;
  const today = data?.today ?? '';
  const counts = useMemo(() => summarizeFinds(finds), [finds]);
  const rows = useMemo(() => filterFinds(finds, view, filters, sort), [finds, view, filters, sort]);

  const fields: FilterFieldDef[] = useMemo(() => {
    const list: FilterFieldDef[] = [
      { kind: 'search', key: 'searchText', placeholder: 'Search title, owner, place or find number...' },
      {
        kind: 'multiSelect', key: 'kind', label: 'Kind',
        options: (Object.keys(KIND_LABELS) as FindKind[]).map((k) => ({ value: k, label: KIND_LABELS[k] })),
      },
      {
        kind: 'multiSelect', key: 'source', label: 'Source', searchable: true, searchPlaceholder: 'Search sources...',
        options: distinctSources(finds).map((s) => ({ value: s, label: s })),
      },
    ];
    if (view === 'answered') {
      list.push({
        kind: 'multiSelect', key: 'answer', label: 'Answer',
        options: (['yes', 'later', 'no', 'ran_out'] as const).map((s) => ({ value: s, label: STATE_LABELS[s] })),
      });
    }
    return list;
  }, [finds, view]);

  if (rolesLoading || (allowed && flagLoading)) return <BrandedLoader message="Loading..." />;
  if (!allowed || !flagOn) {
    return (
      <MobilePageWrapper>
        <PageHeader icon={Binoculars} title="Finds" />
        <Card><CardContent className="p-4 text-sm text-muted-foreground">This page is not turned on for your account.</CardContent></Card>
      </MobilePageWrapper>
    );
  }
  // The loader only while there is nothing to show yet; a refresh keeps the list on screen.
  if (isLoading && !data) return <BrandedLoader message="Loading finds..." />;

  const refresh = () => { void refetch(); };
  const pickView = (next: FindView) => { setView(view === next ? 'waiting' : next); setShown(PAGE); setSelected(new Set()); };

  // The open find lives in the address (?find=96), so the board and the chat can link to one.
  const openParam = params.get('find');
  const openId = openParam && /^\d+$/.test(openParam) ? Number(openParam) : null;
  const openFind = openId !== null ? (finds ?? []).find((f) => f.id === openId) ?? null : null;
  const openIndex = openFind ? rows.findIndex((f) => f.id === openFind.id) : -1;
  // Replace, not push: opening a find is a state of this page, and the list must not jump (Gotcha #80).
  const setOpen = (id: number | null) => {
    const next = new URLSearchParams(params);
    if (id === null) next.delete('find'); else next.set('find', String(id));
    setParams(next, { replace: true });
  };

  const answerOne = async (find: SalesFind, answer: FindAnswer): Promise<boolean> => {
    // Worked out before the save: the row leaves this list once it is answered.
    const nextId = nextFindId(rows, find.id);
    try {
      const { leadId } = await answerFinds([find.id], answer);
      setSelected((old) => { if (!old.has(find.id)) return old; const s = new Set(old); s.delete(find.id); return s; });
      if (answer.answer === 'yes') {
        toast.success('It is a lead now', leadId ? { action: { label: 'Open lead', onClick: () => navigate(`/leads/${leadId}`) } } : undefined);
      } else if (answer.answer === 'no') toast.success(`No · ${NO_REASON_LABELS[answer.reason]}`);
      else if (answer.answer === 'later') toast.success('Later');
      else toast.success('Answer taken off');
      // On the waiting views the answered find has left the list: open the next one.
      if (view !== 'answered' && answer.answer !== 'clear') setOpen(nextId);
      return true;
    } catch (error) {
      toast.error('That did not save', { description: error instanceof Error ? error.message : undefined });
      return false;
    }
  };

  const answerMany = async (answer: FindAnswer): Promise<boolean> => {
    const ids = Array.from(selected);
    try {
      await answerFinds(ids, answer);
      toast.success(`${answer.answer === 'no' ? 'No' : 'Later'} for ${ids.length} ${ids.length === 1 ? 'find' : 'finds'}`);
      setSelected(new Set());
      setBulk(null);
      return true;
    } catch (error) {
      toast.error('That did not save', { description: error instanceof Error ? error.message : undefined });
      return false;
    }
  };

  const toggle = (id: number) => setSelected((old) => { const s = new Set(old); if (s.has(id)) s.delete(id); else s.add(id); return s; });
  const selectable = rows.filter(canSelect);
  const allSelected = selectable.length > 0 && selectable.every((f) => selected.has(f.id));
  const selectAll = () => setSelected(allSelected ? new Set() : new Set(selectable.map((f) => f.id)));

  const tiles: { key: FindView; label: string; value: number; icon: typeof Inbox; tone: string; title: string }[] = [
    { key: 'waiting', label: 'Waiting', value: counts.waiting, icon: Inbox, tone: 'text-primary', title: 'Every find with no answer yet, whatever its score' },
    { key: 'dated', label: 'Has a due date', value: counts.dated, icon: CalendarClock, tone: 'text-warning', title: 'Waiting, with a date it must be answered by' },
    { key: 'strong', label: `Scored ${STRONG_SCORE} and up`, value: counts.strong, icon: TrendingUp, tone: 'text-primary', title: `Waiting, scored ${STRONG_SCORE} or more` },
    { key: 'under3', label: `Scored under ${STRONG_SCORE}`, value: counts.under3, icon: TrendingDown, tone: 'text-muted-foreground', title: `Waiting, scored under ${STRONG_SCORE}` },
    { key: 'answered', label: 'Answered or ran out', value: counts.answered, icon: CheckCheck, tone: 'text-muted-foreground', title: `Yes ${counts.yes} · Later ${counts.later} · No ${counts.no} · Ran out ${counts.ranOut}` },
  ];

  const visible = rows.slice(0, shown);
  const answeredView = view === 'answered';
  const viewWords = view === 'dated' ? ' with a due date' : view === 'strong' ? ` scored ${STRONG_SCORE} and up` : view === 'under3' ? ` scored under ${STRONG_SCORE}` : answeredView ? ' answered or ran out' : ' waiting';

  return (
    <>
      <MobilePageWrapper>
        <PageHeader
          icon={Binoculars}
          title="Finds"
          description={`What the scout found · ${counts.waiting} waiting for a yes, a no or a later`}
          actions={
            <Button variant="ghost" size="sm" onClick={refresh} disabled={isFetching}>
              <RefreshCw className={cn('mr-1 h-3 w-3', isFetching && 'animate-spin')} />
              Refresh
            </Button>
          }
          mobileActions={[{ label: isFetching ? 'Refreshing...' : 'Refresh', icon: RefreshCw, onClick: refresh, disabled: isFetching }]}
        />

        <div className="space-y-2">
          {/* Counts, never dollars. Tap a tile to see those finds; tap it again to go back to everything waiting. */}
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
            entityName="Finds"
            fields={fields}
            values={filters as unknown as FilterValues}
            onChange={(patch) => { setFilters({ ...filters, ...(patch as Partial<FindFilters>) }); setShown(PAGE); }}
            onClearAll={() => { setFilters({ ...DEFAULT_FIND_FILTERS }); setShown(PAGE); }}
            resultCount={rows.length}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {rows.length} {rows.length === 1 ? 'find' : 'finds'}{viewWords}
              {data?.as_of ? ` · as of ${format(new Date(data.as_of), 'h:mm a')}` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {selectable.length > 0 && (
                <Button type="button" variant="ghost" size="sm" className="min-h-[36px]" onClick={selectAll}>
                  {allSelected ? 'Clear ticks' : `Tick all ${selectable.length}`}
                </Button>
              )}
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Order
                <NativeSelect aria-label="Order" value={sort} onValueChange={(v) => setSort(v as FindSort)} className="h-9 w-auto min-w-[11rem]">
                  <option value="due">{answeredView ? 'Most recently answered' : 'Due date, then score'}</option>
                  <option value="score">Highest score</option>
                  <option value="newest">Newest find</option>
                  <option value="oldest">Oldest find</option>
                </NativeSelect>
              </label>
            </div>
          </div>

          {isError && !data ? (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <p className="text-sm">Could not load the finds.</p>
                <Button size="sm" variant="outline" onClick={refresh}>Try again</Button>
              </CardContent>
            </Card>
          ) : rows.length === 0 ? (
            <Card>
              <CardContent className="p-4 text-sm text-muted-foreground">
                {(finds ?? []).length === 0 ? 'No finds yet. The scout adds them each weekday morning.'
                  : view === 'waiting' && counts.waiting === 0 ? 'Nothing is waiting. Every find has an answer.'
                  : 'Nothing matches.'}
              </CardContent>
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="hidden items-center border-b bg-muted/40 py-2 pr-3 text-xs font-medium text-muted-foreground md:flex">
                <span className="w-11 shrink-0" />
                <span className="w-10 shrink-0 text-center">Score</span>
                <div className={cn('ml-3 min-w-0 flex-1', ROW_GRID)}>
                  <span>Find</span>
                  <span>Owner and place</span>
                  <span>Why it is here</span>
                  <span className="text-right">{answeredView ? 'Answer' : 'Due'}</span>
                </div>
                <span className="w-7 shrink-0" />
              </div>
              <ul aria-label="Finds" className="divide-y">
                {visible.map((find) => (
                  <FindRow
                    key={find.id}
                    find={find}
                    selected={selected.has(find.id)}
                    onToggle={() => toggle(find.id)}
                    onOpen={() => setOpen(find.id)}
                  />
                ))}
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

          {!answeredView && counts.answered > 0 && (
            <button
              type="button"
              onClick={() => pickView('answered')}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-left text-sm text-muted-foreground hover:bg-accent/50"
            >
              <span>{counts.answered} answered or ran out</span>
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          )}
          {answeredView && (data?.older_left_out ?? 0) > 0 && (
            <p className="text-xs text-muted-foreground">
              {data!.older_left_out} older {data!.older_left_out === 1 ? 'find' : 'finds'} (a no or a ran-out find more than 90 days back) {data!.older_left_out === 1 ? 'is' : 'are'} kept on record and not listed.
            </p>
          )}

          {/* Room under the list for the bar below, so it never covers the last row. */}
          {selected.size > 0 && <div className="h-24" aria-hidden="true" />}
        </div>
      </MobilePageWrapper>

      {/* One answer for several finds. A sibling of the page wrapper, so it pins to the screen (Gotcha #41). */}
      {selected.size > 0 && (
        <div
          role="region"
          aria-label="Answer the ticked finds"
          className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center gap-2 rounded-xl border bg-background p-2 shadow-lg"
        >
          <span className="min-w-0 flex-1 truncate pl-2 text-sm font-medium tabular-nums">{selected.size} ticked</span>
          <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => setBulk('no')}>No</Button>
          <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => setBulk('later')}>Later</Button>
          <Button type="button" variant="ghost" className="min-h-[44px]" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      <Dialog open={bulk !== null} onOpenChange={(next) => { if (!next) setBulk(null); }}>
        <DialogContent className={TOP_DIALOG} onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{bulk === 'no' ? 'No' : 'Later'} for {selected.size} {selected.size === 1 ? 'find' : 'finds'}</DialogTitle>
            <DialogDescription>One answer for every find you ticked. A yes is given one find at a time.</DialogDescription>
          </DialogHeader>
          {bulk === 'no' && <NoForm today={today} count={selected.size} reasons={data?.no_reasons} onCancel={() => setBulk(null)} onSubmit={answerMany} />}
          {bulk === 'later' && <LaterForm today={today} count={selected.size} onCancel={() => setBulk(null)} onSubmit={answerMany} />}
        </DialogContent>
      </Dialog>

      <FindDetailSheet
        find={openFind}
        missingId={openFind ? null : openId}
        open={openId !== null && !!data}
        today={today}
        reasons={data?.no_reasons ?? []}
        position={openIndex >= 0 ? { index: openIndex, total: rows.length } : null}
        onStep={(direction) => { const target = rows[openIndex + direction]; if (target) setOpen(target.id); }}
        onClose={() => setOpen(null)}
        onAnswer={answerOne}
        onOpenLead={(leadId) => navigate(`/leads/${leadId}`)}
      />
    </>
  );
}

function FindRow({ find, selected, onToggle, onOpen }: { find: SalesFind; selected: boolean; onToggle: () => void; onOpen: () => void }) {
  const due = dueText(find);
  const tone = dueTone(find);
  const waiting = find.state === 'waiting';
  const place = [find.owner, find.location].filter((v) => v && !/^not stated$/i.test(v.trim())).join(' · ');
  return (
    <li className={cn('flex items-stretch', selected && 'bg-primary/5')}>
      {canSelect(find) ? (
        <label className="flex w-11 shrink-0 cursor-pointer items-center justify-center">
          <Checkbox checked={selected} onCheckedChange={onToggle} aria-label={`Tick find ${find.id}: ${find.title}`} />
        </label>
      ) : (
        <span className="w-11 shrink-0" />
      )}
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open find ${find.id}: ${find.title}`}
        className="flex min-h-[64px] min-w-0 flex-1 items-start gap-3 py-3 pr-3 text-left hover:bg-accent/50 md:items-center"
      >
        <span
          title={`Score ${scoreText(find.score)} of 5`}
          className={cn(
            'flex h-9 w-10 shrink-0 items-center justify-center rounded-md text-sm font-bold tabular-nums',
            find.score >= 4 ? 'bg-primary text-primary-foreground' : find.score >= STRONG_SCORE ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground',
          )}
        >
          {scoreText(find.score)}
        </span>

        <div className={cn('min-w-0 flex-1 space-y-1 md:space-y-0', ROW_GRID)}>
          <div className="min-w-0">
            <p className="line-clamp-2 text-sm font-semibold md:line-clamp-1">{find.title}</p>
            <p className="truncate text-xs text-muted-foreground">
              <span title={KIND_HINTS[find.kind]}>{KIND_LABELS[find.kind]}</span> · {find.source} · <span className="tabular-nums">#{find.id}</span> · {foundText(find)}
            </p>
          </div>

          <p className="truncate text-xs text-muted-foreground">{place}</p>

          <p className="line-clamp-2 text-xs text-muted-foreground">{find.why}</p>

          <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
            {waiting ? (
              due && (
                <Badge variant="outline" className={cn('font-normal', tone === 'soon' && 'border-amber-300 text-amber-700')}>{due}</Badge>
              )
            ) : (
              <Badge variant="outline" className={cn('font-normal', find.state === 'yes' && 'border-primary/40 text-primary')}>{answerText(find)}</Badge>
            )}
            {waiting && find.client && <Badge variant="outline" className="font-normal">Client: {find.client.name}</Badge>}
            {find.changed_since_answer && <Badge variant="outline" className="border-amber-300 font-normal text-amber-700">Updated since</Badge>}
          </div>
        </div>

        <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-muted-foreground md:mt-0" aria-hidden="true" />
      </button>
    </li>
  );
}
