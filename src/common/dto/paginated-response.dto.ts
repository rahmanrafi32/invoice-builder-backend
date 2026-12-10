export class PaginatedResponseDto<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;

  static of<T>(
    data: T[],
    total: number,
    { page, limit }: { page: number; limit: number },
  ): PaginatedResponseDto<T> {
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }
}
