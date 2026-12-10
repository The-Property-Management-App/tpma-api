// me.model.ts
import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class Me {
  @Field() id!: string;
  @Field({ nullable: true }) name?: string;
  @Field(() => [String]) roles!: string[];
  @Field(() => [String]) orgs!: string[];
  @Field(() => [String]) entitlements!: string[];
}
