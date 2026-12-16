import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { BidMedia, UploadBidMediaParams } from '@/types/bid';
import { toast } from 'sonner';
import { compressImage } from '@/utils/imageCompression';
import { validateMediaFile, generateStoragePath } from '@/utils/mediaMetadata';
import { useAuth } from '@/contexts/AuthContext';

/**
 * What happened to one upload. `upload()` returns null both when a file failed
 * and when it was saved to send later, so a caller that only has that cannot
 * tell the two apart — the capture pages said "uploaded" and threw the photo
 * away on a failure. Callers that tell the user what happened use this.
 */
export type BidMediaUploadOutcome =
  | { outcome: 'uploaded'; media: BidMedia }
  | { outcome: 'queued'; media: null }
  | { outcome: 'failed'; media: null; error: Error };

interface UseBidMediaUploadResult {
  /** The uploaded row, or null if it failed OR was queued while offline. */
  upload: (params: UploadBidMediaParams) => Promise<BidMedia | null>;
  /** Same upload, but says which of the three things happened. */
  uploadWithOutcome: (params: UploadBidMediaParams) => Promise<BidMediaUploadOutcome>;
  isUploading: boolean;
  progress: number;
  error: Error | null;
}

/**
 * Hook for uploading bid media with progress tracking, validation, and error rollback
 */
export function useBidMediaUpload(): UseBidMediaUploadResult {
  const { user } = useAuth();
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<Error | null>(null);

  const uploadWithOutcome = async (params: UploadBidMediaParams): Promise<BidMediaUploadOutcome> => {
    setIsUploading(true);
    setProgress(0);
    setError(null);

    try {
      // Current user from AuthContext — no auth round-trip on the upload path (Gotcha #63)
      if (!user) throw new Error('No user found');

      let fileToUpload = params.file;
      const fileType = params.file.type.startsWith('image/') ? 'image'
        : params.file.type.startsWith('video/') ? 'video'
        : 'document';

      // Validate file before processing
      const validation = validateMediaFile(params.file);
      if (!validation.isValid) {
        throw new Error(validation.error || 'Invalid file');
      }

      // Compress images (not videos or documents)
      if (fileType === 'image') {
        setProgress(10);

        fileToUpload = await compressImage(params.file, {
          maxWidth: 1920,
          maxHeight: 1920,
          quality: 0.85,
          targetSizeKB: 500
        });

        setProgress(20);
      }

      setProgress(30);

      // Check if online - queue for later if offline
      if (!navigator.onLine) {
        console.log('📴 Offline - queueing bid media upload');

        const { addBidMediaToQueue } = await import('@/utils/syncQueue');
        await addBidMediaToQueue(fileToUpload, {
          bidId: params.bid_id,
          caption: params.caption,
          description: params.description,
          latitude: params.latitude,
          longitude: params.longitude,
          altitude: params.altitude,
          locationName: params.location_name,
          takenAt: params.taken_at,
          deviceModel: params.device_model,
          uploadSource: params.upload_source,
          duration: params.duration,
        });

        toast.info('Queued for upload', {
          description: 'Media will upload automatically when connection is restored',
        });

        setIsUploading(false);
        setProgress(0);
        return { outcome: 'queued', media: null };
      }

      // Determine bucket based on file type
      const bucket = fileType === 'document' ? 'bid-documents' : 'bid-media';

      // Generate standardized storage path: {userId}/{bidId}/{timestamp}-{sanitizedFilename}
      const storagePath = generateStoragePath(user.id, params.bid_id, fileToUpload.name);

      // Upload to storage
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(storagePath, fileToUpload, {
          cacheControl: '3600',
          upsert: false,
        });

      if (uploadError) throw uploadError;

      setProgress(70);

      // Store relative path — signed URLs generated on read
      // This matches the project media pattern for consistent security
      const relativePath = uploadData.path;

      setProgress(80);

      // Create database record with all metadata
      const { data: mediaData, error: dbError } = await supabase
        .from('bid_media')
        .insert({
          bid_id: params.bid_id,
          file_url: relativePath,
          file_name: fileToUpload.name,
          mime_type: fileToUpload.type,
          file_type: fileType,
          file_size: fileToUpload.size,
          caption: params.caption || null,
          description: params.description || null,
          duration: params.duration || null,
          // GPS and location metadata
          latitude: params.latitude || null,
          longitude: params.longitude || null,
          altitude: params.altitude || null,
          location_name: params.location_name || null,
          // Capture metadata
          taken_at: params.taken_at || null,
          device_model: params.device_model || null,
          upload_source: params.upload_source || 'web',
          uploaded_by: user.id,
        })
        .select('*')
        .single();

      if (dbError) {
        // Rollback: delete uploaded file from storage
        await supabase.storage.from(bucket).remove([uploadData.path]);
        throw dbError;
      }

      // Fetch user profile separately
      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name, email')
        .eq('id', user.id)
        .single();

      const mediaWithProfile = { ...mediaData, profiles: profile };

      setProgress(100);
      // Success toast is owned by the caller (page or quick-action bar) — the
      // hook used to also fire one, which produced two stacked success toasts
      // per upload.
      return { outcome: 'uploaded', media: mediaWithProfile as BidMedia };
    } catch (err) {
      const error = err as Error;
      setError(error);
      // Error toast is also caller-owned now. We surface the error via the
      // returned `error` state so callers can decide how to render it.
      return { outcome: 'failed', media: null, error };
    } finally {
      setIsUploading(false);
      // Reset progress after a delay
      setTimeout(() => setProgress(0), 500);
    }
  };

  const upload = async (params: UploadBidMediaParams): Promise<BidMedia | null> =>
    (await uploadWithOutcome(params)).media;

  return {
    upload,
    uploadWithOutcome,
    isUploading,
    progress,
    error,
  };
}

