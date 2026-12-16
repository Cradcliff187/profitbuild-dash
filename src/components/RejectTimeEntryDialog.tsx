import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useBusyAction } from "@/hooks/useBusyAction";

interface RejectTimeEntryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Return `false` when the reject did not go through: the reason is then kept and the dialog stays open. */
  onConfirm: (reason: string) => void | boolean | Promise<void | boolean>;
  entryCount: number;
}

export const RejectTimeEntryDialog = ({
  open,
  onOpenChange,
  onConfirm,
  entryCount,
}: RejectTimeEntryDialogProps) => {
  const [reason, setReason] = useState("");

  // Clear the reason and close only once the reject has gone through. A failed
  // reject used to throw away what was typed.
  const [handleConfirm, rejecting] = useBusyAction(async () => {
    if (!reason.trim()) return;
    const result = await onConfirm(reason);
    if (result === false) return;
    setReason("");
    onOpenChange(false);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Reject {entryCount} {entryCount === 1 ? 'Entry' : 'Entries'}
          </DialogTitle>
        </DialogHeader>
        
        <div className="space-y-2">
          <Label htmlFor="rejection-reason">
            Rejection Reason <span className="text-destructive">*</span>
          </Label>
          <Textarea
            id="rejection-reason"
            placeholder="Please provide a reason for rejection..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={rejecting}>
            Cancel
          </Button>
          <Button 
            variant="destructive" 
            onClick={handleConfirm}
            disabled={rejecting || !reason.trim()}
          >
            {rejecting ? 'Rejecting...' : `Reject ${entryCount === 1 ? 'Entry' : 'Entries'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
