import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class FeatureFlag {
  @Field()
  org!: string;

  @Field()
  key!: string;

  @Field()
  enabled!: boolean;

  @Field()
  updatedAt!: string;
}
