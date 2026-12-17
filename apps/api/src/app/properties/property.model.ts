import { Field, Float, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { RatePeriod } from '@tpma-api/prisma';

registerEnumType(RatePeriod, { name: 'RatePeriod' });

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

  @Field(() => RatePeriod)
  ratePeriod!: RatePeriod;

  @Field(() => Int)
  rateCents!: number;

  @Field(() => Int, { nullable: true })
  cleaningFeeCents!: number | null;
}
