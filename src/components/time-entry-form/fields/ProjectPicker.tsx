import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';
import { useRoles } from '@/contexts/RoleContext';
import {
  getProjectCategoryOrFilter,
  getShowSandboxProject,
  SANDBOX_PROJECT_NUMBER,
} from '@/utils/sandboxPreferences';
import { isPTOProject, PTO_PROJECT_NUMBERS } from '@/utils/timeEntries';

interface ProjectOption {
  id: string;
  project_name: string;
  project_number: string;
}

function getProjectDisplayName(p: ProjectOption): string {
  if (isPTOProject(p.project_number)) {
    return p.project_name;
  }
  return `${p.project_number} - ${p.project_name}`;
}

export interface ProjectPickerProps {
  value: string | null;
  onChange: (id: string, projectNumber: string) => void;
  disabled?: boolean;
}

export function ProjectPicker({
  value,
  onChange,
  disabled = false,
}: ProjectPickerProps) {
  const { isAdmin, isManager } = useRoles();
  const isAllProjects = isAdmin || isManager;
  const [open, setOpen] = useState(false);

  // TanStack-owned (was a fetch-once-on-mount useEffect) so the list refetches
  // when the app is resumed and is invalidated by refreshProjectDependentData()
  // the moment a project is created or changes status — a just-approved project
  // has to be pickable here without closing the app.
  const { data: projects = [] } = useQuery({
    queryKey: ['time-entry-projects', isAllProjects, getShowSandboxProject()],
    staleTime: 30 * 1000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<ProjectOption[]> => {
      let query = supabase
        .from('projects')
        .select('id, project_name, project_number, category');

      if (isAllProjects) {
        // Admin / manager filing entries on behalf of any worker need every
        // legitimate project available — no status or category restriction.
        // SYS-TEST sandbox stays hidden unless the per-device toggle is on,
        // matching every other project surface in the app (Rule per
        // sandboxPreferences.ts).
        if (!getShowSandboxProject()) {
          query = query.neq('project_number', SANDBOX_PROJECT_NUMBER);
        }
      } else {
        // Field workers / subs clocking time on themselves see only their
        // construction work + the three PTO buckets (sick / vacation / holiday).
        // getProjectCategoryOrFilter() widens to SYS-TEST only when the
        // per-device sandbox toggle is on — same rule as MobileTimeTracker
        // and fieldProjects.ts.
        query = query
          .in('status', ['approved', 'in_progress'])
          .or(`${getProjectCategoryOrFilter()},project_number.in.(${PTO_PROJECT_NUMBERS.join(',')})`);
      }

      const { data, error } = await query.order('project_number', { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const selected = projects.find((p) => p.id === value);

  return (
    <div className="space-y-2">
      <Label className="flex items-center gap-2">
        <MapPin className="w-4 h-4" />
        Project *
      </Label>
      <Button
        type="button"
        variant="outline"
        className={cn(
          'w-full min-h-[48px] justify-start text-left font-normal',
          !selected && 'text-muted-foreground'
        )}
        onClick={() => !disabled && setOpen((o) => !o)}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        {selected ? getProjectDisplayName(selected) : 'Select project...'}
      </Button>
      {open && !disabled && (
        <div className="mt-2 border rounded-lg bg-card shadow-md relative z-50 max-h-64 overflow-y-auto overscroll-contain">
          {projects.map((project) => (
            <button
              key={project.id}
              type="button"
              className={cn(
                'w-full min-h-[48px] px-4 py-3 text-left border-b last:border-b-0 transition-colors flex items-center justify-between gap-2',
                value === project.id
                  ? 'bg-primary/10 border-l-4 border-l-primary'
                  : 'hover:bg-muted'
              )}
              onClick={() => {
                onChange(project.id, project.project_number);
                setOpen(false);
              }}
            >
              <span className="font-medium truncate min-w-0">
                {getProjectDisplayName(project)}
              </span>
              {value === project.id && <Check className="w-5 h-5 text-primary shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
