import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class Property {
  @Field(() => ID)
  id!: string;

  @Field()
  org!: string;

  @Field()
  name!: string;

  @Field()
  location!: string;

  @Field()
  type!: string;

  @Field()
  rateLabel!: string;

  @Field(() => Int)
  beds!: number;

  @Field(() => Float)
  baths!: number;

  @Field(() => Int)
  sqft!: number;

  @Field()
  available!: boolean;

  @Field()
  imageUrl!: string;

  @Field()
  summary!: string;
}
