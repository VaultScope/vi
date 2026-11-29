export type MetadataObjectType = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/*
See src/test/metadata_types.md
*/

export interface MetadataObject {
  key: string;
  name: string;
  description: string;
  type: MetadataObjectType;
}

export interface Metadata {
  objects: MetadataObject[];
}

const sample_data: Metadata = {
    objects: [
        {
            key: "subs_active",
            name: "Active Subscriptions",
            description: "List of active subscriptions",
            type: 2
        },
    ]
}

export default sample_data;