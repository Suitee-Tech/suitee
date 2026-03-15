import api from './api';

export type PropertyStatus = 
  | 'prospecting'
  | 'in_portfolio'
  | 'published'
  | 'attending'
  | 'negotiating'
  | 'proposal'
  | 'analysis'
  | 'contract'
  | 'rented'
  | 'sold'
  | 'administered'
  | 'rescission'
  | 'available'
  | 'inactive';

export type PropertyType = 'apartment' | 'house' | 'land' | 'commercial';
export type ListingType = 'sale' | 'rent';

export interface Address {
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  postal_code: string;
  formatted_address?: string;
}

export interface Money {
  current_amount: number;
  original_amount?: number;
  currency?: string;
}

export interface Pricing {
  sale_price?: Money;
  rent_price?: Money;
  condominium_fee?: Money;
  property_tax?: Money;
}

export interface Areas {
  total_area_m2: number;
  usable_area_m2: number;
  land_area_m2?: number;
  built_area_m2?: number;
}

export interface Features {
  bedrooms: number;
  bathrooms: number;
  suites: number;
  parking_spaces: number;
}

export interface Media {
  images: { url: string; order: number }[];
}

export interface OwnerRef {
  id: string;
  type: string;
}

export interface PropertyDTO {
  id: string;
  title: string;
  description: string;
  status: PropertyStatus;
  publication_status?: 'draft' | 'published';
  condition?: 'new' | 'used' | 'under_construction';
  property_type: PropertyType;
  listing_type: ListingType;
  address: Address;
  pricing: Pricing;
  areas: Areas;
  features: Features;
  media?: Media;
  owner?: OwnerRef;
  created_at?: string;
  updated_at?: string;
}

export interface PropertyFilter {
  q?: string;
  status?: string;
  type?: string;
  listing_type?: string;
  min_price?: number;
  max_price?: number;
  min_bedrooms?: number;
  min_bathrooms?: number;
  min_area?: number;
  max_area?: number;
  limit?: number;
  offset?: number;
}

export interface CreatePropertyDTO extends Omit<PropertyDTO, 'id' | 'created_at' | 'updated_at'> {}
export interface UpdatePropertyDTO extends Partial<CreatePropertyDTO> {}

class PropertyService {
  private readonly baseUrl = '/properties';

  async getAll(filter?: PropertyFilter) {
    const params = new URLSearchParams();
    if (filter) {
      Object.entries(filter).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      });
    }
    return api.get<{ data: PropertyDTO[], meta: any }>(`${this.baseUrl}?${params.toString()}`);
  }

  async getById(id: string) {
    return api.get<{ data: PropertyDTO }>(`${this.baseUrl}/${id}`);
  }

  async create(data: CreatePropertyDTO) {
    return api.post<{ data: PropertyDTO }>(this.baseUrl, data);
  }

  async update(id: string, data: UpdatePropertyDTO) {
    return api.put<{ data: PropertyDTO }>(`${this.baseUrl}/${id}`, data);
  }

  async delete(id: string) {
    return api.delete(`${this.baseUrl}/${id}`);
  }
}

export const propertyService = new PropertyService();
