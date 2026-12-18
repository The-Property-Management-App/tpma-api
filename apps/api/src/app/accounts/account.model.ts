import { Field, ID, ObjectType } from '@nestjs/graphql';
import { Lease } from '../leases/lease.model';
import { Stay } from '../stays/stay.model';

@ObjectType()
export class CustomerAccount {
  @Field(() => ID)
  sub!: string;

  @Field()
  username!: string;

  @Field()
  name!: string;

  @Field(() => String, { nullable: true })
  email!: string | null;

  @Field(() => [String])
  roles!: string[];

  @Field(() => [Stay])
  stays!: Stay[];

  @Field(() => [Lease])
  leases!: Lease[];
}
