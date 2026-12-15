import { useHistoryState } from '@/hooks/useHistoryState';

interface UsePaginationProps {
  totalItems: number;
  pageSize: number;
  initialPage?: number;
  /**
   * Give the list a name (e.g. "projects.page") to have its page number come
   * back when the user returns with Back. Omit for the old behaviour.
   */
  historyKey?: string;
}

interface UsePaginationReturn {
  currentPage: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  goToPage: (page: number) => void;
  goToNextPage: () => void;
  goToPreviousPage: () => void;
  getPageNumbers: () => number[];
}

export const usePagination = ({
  totalItems,
  pageSize,
  initialPage = 1,
  historyKey,
}: UsePaginationProps): UsePaginationReturn => {
  const [storedPage, setCurrentPage] = useHistoryState<number>(historyKey ?? null, initialPage);

  const totalPages = Math.ceil(totalItems / pageSize);
  // A remembered page can outlive the rows that filled it (a filter was
  // cleared elsewhere, rows were deleted). Show the last real page instead of
  // an empty one. While nothing has loaded yet (totalPages 0) keep the stored
  // page so it is still there when the rows arrive.
  const currentPage = totalPages > 0 ? Math.min(storedPage, totalPages) : storedPage;
  
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);
  
  const hasNextPage = currentPage < totalPages;
  const hasPreviousPage = currentPage > 1;

  const goToPage = (page: number) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  const goToNextPage = () => {
    if (hasNextPage) {
      setCurrentPage(currentPage + 1);
    }
  };

  const goToPreviousPage = () => {
    if (hasPreviousPage) {
      setCurrentPage(currentPage - 1);
    }
  };

  const getPageNumbers = () => {
    const pageNumbers: number[] = [];
    const maxVisiblePages = 5;
    
    if (totalPages <= maxVisiblePages) {
      for (let i = 1; i <= totalPages; i++) {
        pageNumbers.push(i);
      }
    } else {
      const halfVisible = Math.floor(maxVisiblePages / 2);
      let startPage = Math.max(1, currentPage - halfVisible);
      const endPage = Math.min(totalPages, startPage + maxVisiblePages - 1);
      
      if (endPage - startPage < maxVisiblePages - 1) {
        startPage = Math.max(1, endPage - maxVisiblePages + 1);
      }
      
      for (let i = startPage; i <= endPage; i++) {
        pageNumbers.push(i);
      }
    }
    
    return pageNumbers;
  };

  return {
    currentPage,
    totalPages,
    startIndex,
    endIndex,
    hasNextPage,
    hasPreviousPage,
    goToPage,
    goToNextPage,
    goToPreviousPage,
    getPageNumbers,
  };
};