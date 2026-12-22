// The import service imports the browser Supabase client for its optional AI step, which the
// sync never uses. The runner swaps that import for this stub so nothing here can reach the database.
export const supabase = {
  functions: { invoke: async () => { throw new Error('estimate sync does not call edge functions'); } },
};
