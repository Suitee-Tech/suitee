import api from './api';

export type ProofKind = 'payout' | 'charge' | 'commission';

export interface ProofUploadResponse {
  url: string;
  filename: string;
  size_bytes: number;
  expires_at: string;
}

class ProofService {
  private readonly baseUrl = '/proofs';

  async upload(file: File, kind: ProofKind): Promise<ProofUploadResponse> {
    const form = new FormData();
    form.append('file', file);
    form.append('kind', kind);
    const res = await api.post<{ data: ProofUploadResponse }>(this.baseUrl, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data?.data;
  }
}

export const proofService = new ProofService();

