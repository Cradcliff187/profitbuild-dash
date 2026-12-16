import { useParams, useNavigate } from "react-router-dom";
import { useProjectContext } from "@/components/ProjectDetailView";
import { QuoteForm } from "@/components/QuoteForm";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import { updateQuote } from "@/utils/quoteSave";

export function QuoteEditRoute() {
  const { quoteId } = useParams<{ quoteId: string }>();
  const { quotes, estimates, projectId, loadProjectData } = useProjectContext();
  const navigate = useNavigate();

  const quote = quotes.find(q => q.id === quoteId);

  if (!quote) {
    return (
      <Card>
        <CardContent className="p-6 text-center text-sm text-muted-foreground">
          Quote not found
        </CardContent>
      </Card>
    );
  }

  return (
    <QuoteForm
      estimates={estimates}
      initialQuote={quote}
      onSave={async (updated) => {
        // This used to reload and go back without writing anything. A failed
        // save now stays on the form, so nothing typed is lost (Gotcha #89).
        try {
          await updateQuote(updated);
        } catch (error) {
          console.error("Error saving quote:", error);
          toast.error((error as { message?: string })?.message || "Failed to save quote. Please try again.");
          return;
        }
        toast.success("Quote Updated", {
          description: `Quote ${updated.quoteNumber} has been updated successfully.`,
        });
        // Awaited so the list this returns to shows the saved quote.
        await loadProjectData();
        navigate(`/projects/${projectId}/estimates?tab=quotes`);
      }}
      onCancel={() => {
        navigate(`/projects/${projectId}/estimates?tab=quotes`);
      }}
      mode="edit"
    />
  );
}

