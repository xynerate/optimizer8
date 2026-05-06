import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Tables, TablesInsert, TablesUpdate } from '@/integrations/supabase/types';
import { toast } from 'sonner';

type OffCut = Tables<'off_cuts'>;
type OffCutInsert = TablesInsert<'off_cuts'>;
type OffCutUpdate = TablesUpdate<'off_cuts'>;

export function useOffCuts() {
  const queryClient = useQueryClient();

  const offCutsQuery = useQuery({
    queryKey: ['off-cuts'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('off_cuts')
        .select('*')
        .order('stone_name');
      if (error) throw error;
      return data as OffCut[];
    },
  });

  const createOffCut = useMutation({
    mutationFn: async (offCut: Omit<OffCutInsert, 'id' | 'created_at' | 'updated_at'>) => {
      const { data, error } = await supabase
        .from('off_cuts')
        .insert(offCut)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['off-cuts'] });
      toast.success('Off-cut added successfully');
    },
    onError: (error) => {
      console.error('Failed to create off-cut:', error);
      toast.error('Failed to add off-cut. Make sure you have admin permissions.');
    },
  });

  const updateOffCut = useMutation({
    mutationFn: async ({ id, ...updates }: OffCutUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from('off_cuts')
        .update(updates)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['off-cuts'] });
      toast.success('Off-cut updated successfully');
    },
    onError: (error) => {
      console.error('Failed to update off-cut:', error);
      toast.error('Failed to update off-cut.');
    },
  });

  const deleteOffCut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('off_cuts')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['off-cuts'] });
      toast.success('Off-cut deleted successfully');
    },
    onError: (error) => {
      console.error('Failed to delete off-cut:', error);
      toast.error('Failed to delete off-cut.');
    },
  });

  return {
    offCuts: offCutsQuery.data ?? [],
    isLoading: offCutsQuery.isLoading,
    error: offCutsQuery.error,
    createOffCut,
    updateOffCut,
    deleteOffCut,
  };
}
