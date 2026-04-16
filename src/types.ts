export interface UploadedFace {
  id: string;
  url: string;
  timestamp: number;
  uid: string;
}

export interface Character {
  id: string;
  name: string;
  images: string[];
  timestamp: number;
  uid: string;
}

export interface BlendedResult {
  id: string;
  url: string;
  face1Id: string;
  face2Id: string;
  blendRatio: number;
  features: {
    eyes: boolean;
    nose: boolean;
    mouth: boolean;
    skin: boolean;
    hair: boolean;
  };
  timestamp: number;
  uid: string;
}

export type BlendFeature = keyof BlendedResult['features'];

export interface Identity {
  type: 'single' | 'character';
  id: string;
  name?: string;
  url?: string;
  images?: string[];
}
