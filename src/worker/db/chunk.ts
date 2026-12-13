export const IN_ARRAY_CHUNK_SIZE = 80;

/**
 * D1 enforces a 100 bound-parameter limit per SQL statement.
 * Reserve 15 parameters for ON CONFLICT DO UPDATE / WHERE clauses.
 */
export function calcInsertChunkSize(columnCount: number): number {
  if (columnCount <= 0) {
    throw new Error('columnCount must be positive');
  }
  return Math.max(1, Math.floor(85 / columnCount));
}

export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) {
    throw new Error('chunkSize must be positive');
  }
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}
