import { useProjectContext } from "@/components/ProjectDetailView";
import { ProjectEstimatesView } from "@/components/ProjectEstimatesView";
import { JobEstimateSendsCard } from "@/components/estimates/JobEstimateSendsCard";
import { JobNextStepCard } from "@/components/estimates/JobNextStepCard";

export function ProjectEstimatesRoute() {
  const { project, estimates, quotes, loadProjectData } = useProjectContext();

  return (
    <div className="space-y-3">
      {/* When the proposal went out, by JOB: shown whether or not the job has an estimate in the app (Rule 56). */}
      <JobEstimateSendsCard projectId={project.id} />
      {/* Who follows it up, and when: for a job with no lead (Rule 57). */}
      <JobNextStepCard projectId={project.id} />
      <ProjectEstimatesView
        projectId={project.id}
        estimates={estimates}
        quotes={quotes}
        onRefresh={loadProjectData}
      />
    </div>
  );
}

