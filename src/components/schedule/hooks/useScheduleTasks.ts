/**
 * Hook for loading and managing schedule tasks
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { ScheduleTask, TaskDependency } from '@/types/schedule';
import { isSchedulableCategory, parseScheduleNotes } from '@/utils/scheduleNotes';

interface UseScheduleTasksProps {
  projectId: string;
  projectStartDate?: Date;
  projectEndDate?: Date;
}

/**
 * Load and manage schedule tasks from database
 */
export function useScheduleTasks({
  projectId,
  projectStartDate,
  projectEndDate
}: UseScheduleTasksProps) {
  const [tasks, setTasks] = useState<ScheduleTask[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  
  // This hook backs only the field job hub. It used to run useProgressTracking
  // too: three more requests, one after the other (every approved line, every
  // change-order line, every expense correlation with its amount) to fill
  // `progress` and `actual_cost` — which no field screen reads — and the hub's
  // loader waited on them. The desktop Gantt has its own copy of that hook.

  /**
   * Load tasks from database
   */
  const loadTasks = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      
      // Load approved estimate with line items
      const { data: estimate, error: estError } = await supabase
        .from('estimates')
        .select(`
          id,
          estimate_line_items (
            id,
            category,
            description,
            quantity,
            cost_per_unit,
            total_cost,
            scheduled_start_date,
            scheduled_end_date,
            duration_days,
            dependencies,
            is_milestone,
            schedule_notes
          )
        `)
        .eq('project_id', projectId)
        .eq('status', 'approved')
        .order('date_created', { ascending: false })
        .limit(1)
        .maybeSingle();
      
      if (estError) throw estError;
      
      // Load approved change orders with line items
      const { data: changeOrders, error: coError } = await supabase
        .from('change_orders')
        .select(`
          id,
          change_order_number,
          change_order_line_items (
            id,
            category,
            description,
            quantity,
            cost_per_unit,
            total_cost,
            scheduled_start_date,
            scheduled_end_date,
            duration_days,
            dependencies,
            is_milestone,
            schedule_notes
          )
        `)
        .eq('project_id', projectId)
        .eq('status', 'approved');
      
      if (coError) throw coError;
      
      // Convert to ScheduleTask format
      const estimateTasks = convertLineItemsToTasks(
        estimate?.estimate_line_items || [],
        false
      );
      
      const changeOrderTasks = (changeOrders || []).flatMap((co: any) =>
        convertLineItemsToTasks(
          co.change_order_line_items || [],
          true,
          co.change_order_number
        )
      );
      
      const allTasks = [...estimateTasks, ...changeOrderTasks];
      setTasks(allTasks);
    } catch (err) {
      console.error('Error loading schedule tasks:', err);
      setError(err as Error);
    } finally {
      setIsLoading(false);
    }
  }, [projectId, projectStartDate, projectEndDate]);
  
  // Freshness is invalidation/refocus-driven here, NOT subscription-driven.
  //
  // This hook used to open a `postgres_changes` channel on estimate_line_items
  // + change_order_line_items. That is the exact shape behind the P0 login loop
  // (Gotchas #53/#55): `channel.subscribe()` calls `_getAccessToken` →
  // `auth.getSession()` → `__loadSession`, which can fire a token refresh; do
  // that on a field surface and you are one bad clock away from the cascade
  // (Gotcha #56). Rule 35 requires zero realtime on the field experience, and
  // this hook backs the field project view — it was the last violation.
  //
  // It was also indiscriminate: no `filter:` clause, so ANY admin editing ANY
  // estimate line on ANY project in the company triggered a full reload of this
  // worker's task list; and the channel name was the hardcoded string
  // 'schedule-changes', so two mounts would collide on one channel.
  //
  // Nothing is lost that mattered: local edits already call loadTasks() through
  // updateTask/updateTaskDates, and a refocus covers changes made elsewhere —
  // the same model every other field surface uses (Rule 37). Do not reintroduce
  // a channel here.
  // Held in a ref, not a dep: callers pass `projectStartDate ?? new Date()`, so
  // loadTasks' identity changes on every render whenever the project has no
  // start date — depending on it directly would add/remove these listeners on
  // every render.
  const loadTasksRef = useRef(loadTasks);
  loadTasksRef.current = loadTasks;

  useEffect(() => {
    // Coming back to the app fires BOTH events, so without the gap check every
    // resume loaded the task list twice.
    let lastReload = 0;
    const onFocus = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastReload < 2000) return;
      lastReload = now;
      loadTasksRef.current();
    };
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Load tasks on mount and when project changes
  useEffect(() => {
    console.log('[useScheduleTasks] Loading tasks for project:', projectId);
    loadTasks();
  }, [projectId]);
  
  /**
   * Convert line items to ScheduleTask format
   */
  const convertLineItemsToTasks = (
    lineItems: any[],
    isChangeOrder: boolean,
    coNumber?: string
  ): ScheduleTask[] => {
    // Only schedulable WORK categories become tasks. Materials (procurement)
    // and management (overhead) are excluded — see SCHEDULABLE_CATEGORIES.
    return lineItems
      .filter((item) => isSchedulableCategory(item.category))
      .map((item) => {
      // Use description only - badge indicates it's a change order
      const taskName = item.description;

      // Parse schedule phases & completion from schedule_notes
      const parsedNotes = parseScheduleNotes(item.schedule_notes);
      const phases = parsedNotes.phases;
      const hasMultiplePhases = !!phases && phases.length > 1;
      const completed = parsedNotes.completed;

      // Calculate overall start/end from phases OR use scheduled dates
      let startDate: Date;
      let endDate: Date;
      
      if (phases && phases.length > 0) {
        startDate = new Date(phases[0].start_date);
        endDate = new Date(phases[phases.length - 1].end_date);
      } else {
        startDate = item.scheduled_start_date 
          ? new Date(item.scheduled_start_date)
          : projectStartDate 
          ? new Date(projectStartDate)
          : new Date();
        
        endDate = item.scheduled_end_date
          ? new Date(item.scheduled_end_date)
          : new Date(startDate.getTime() + 7 * 24 * 60 * 60 * 1000);
      }
      
      // Parse dependencies from JSONB
      let dependencies: TaskDependency[] = [];
      if (item.dependencies) {
        try {
          const parsed = typeof item.dependencies === 'string' 
            ? JSON.parse(item.dependencies) 
            : item.dependencies;
          dependencies = Array.isArray(parsed) ? parsed : [];
        } catch (e) {
          console.warn('Failed to parse dependencies:', e);
          dependencies = [];
        }
      }
      
      return {
        id: item.id,
        name: taskName,
        category: item.category,
        start: startDate.toISOString().split('T')[0],
        end: endDate.toISOString().split('T')[0],
        progress: 0, // not shown on the field hub; see the note at the top of the hook
        dependencies: dependencies,
        custom_class: isChangeOrder ? 'change-order' : item.category,
        isChangeOrder,
        schedule_notes: item.schedule_notes,
        phases: phases,
        has_multiple_phases: hasMultiplePhases,
        completed: completed,
        estimated_cost: item.total_cost || 0,
        actual_cost: 0, // not shown on the field hub
        payee_id: undefined,
        payee_name: undefined,
        change_order_number: coNumber
      };
    });
  };
  
  /**
   * Update a task in the database
   */
  const updateTask = useCallback(async (updatedTask: ScheduleTask) => {
    const table = updatedTask.isChangeOrder 
      ? 'change_order_line_items' 
      : 'estimate_line_items';
    
    const startDate = new Date(updatedTask.start);
    const endDate = new Date(updatedTask.end);
    const duration = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    
    // Serialize phases, completion status, and notes back to schedule_notes JSON
    let scheduleNotesJson: string | undefined;
    
    // Extract task-level notes from existing schedule_notes if present
    let taskNotes: string | undefined;
    try {
      if (updatedTask.schedule_notes) {
        const parsed = JSON.parse(updatedTask.schedule_notes);
        if (typeof parsed.notes === 'string') {
          taskNotes = parsed.notes;
        }
      }
    } catch (e) {
      // If not JSON, treat entire schedule_notes as plain notes
      taskNotes = updatedTask.schedule_notes;
    }
    
    if (updatedTask.has_multiple_phases && updatedTask.phases) {
      // Multi-phase task: serialize phases array and notes
      scheduleNotesJson = JSON.stringify({ 
        phases: updatedTask.phases,
        notes: taskNotes || undefined
      });
    } else if (typeof updatedTask.completed === 'boolean') {
      // Single-phase task: serialize completion status and notes
      scheduleNotesJson = JSON.stringify({ 
        completed: updatedTask.completed,
        notes: taskNotes || undefined
      });
    } else {
      // Fallback: preserve original schedule_notes
      scheduleNotesJson = updatedTask.schedule_notes;
    }
    
    const { error } = await supabase
      .from(table)
      .update({
        scheduled_start_date: updatedTask.start,
        scheduled_end_date: updatedTask.end,
        duration_days: duration,
        dependencies: updatedTask.dependencies as any,
        schedule_notes: scheduleNotesJson
      })
      .eq('id', updatedTask.id);
    
    if (error) throw error;
    
    // Update local state
    setTasks(prev => prev.map(t => t.id === updatedTask.id ? updatedTask : t));
    
    return updatedTask;
  }, []);
  
  /**
   * Update task dates (for drag & drop)
   */
  const updateTaskDates = useCallback(async (
    taskId: string,
    start: Date,
    end: Date
  ) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    
    const table = task.isChangeOrder 
      ? 'change_order_line_items' 
      : 'estimate_line_items';
    
    const duration = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    
    const { error } = await supabase
      .from(table)
      .update({
        scheduled_start_date: start.toISOString().split('T')[0],
        scheduled_end_date: end.toISOString().split('T')[0],
        duration_days: duration
      })
      .eq('id', taskId);
    
    if (error) throw error;
    
    // Update local state
    setTasks(prev => prev.map(t => 
      t.id === taskId 
        ? { 
            ...t, 
            start: start.toISOString().split('T')[0], 
            end: end.toISOString().split('T')[0] 
          }
        : t
    ));
  }, [tasks]);
  
  return {
    tasks,
    isLoading,
    error,
    loadTasks,
    updateTask,
    updateTaskDates,
  };
}

