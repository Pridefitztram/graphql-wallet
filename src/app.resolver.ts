import { Args, Info, Query, Resolver } from '@nestjs/graphql';
import {
  type GraphQLResolveInfo,
  type SelectionSetNode,
  getDirectiveValues,
  GraphQLIncludeDirective,
  GraphQLSkipDirective,
  Kind,
} from 'graphql';
import { PrismaService } from './prisma/prisma.service.js';
import { statement } from './statement.js';

function selectedFields({
  fieldNodes,
  fragments,
  variableValues,
}: GraphQLResolveInfo) {
  const fields = new Set<string>();
  const visited = new Set<string>();
  function collect(selection?: SelectionSetNode) {
    for (const node of selection?.selections ?? []) {
      const skip = getDirectiveValues(
        GraphQLSkipDirective,
        node,
        variableValues,
      );
      const include = getDirectiveValues(
        GraphQLIncludeDirective,
        node,
        variableValues,
      );
      if (skip?.if === true || include?.if === false) continue;

      if (node.kind === Kind.FRAGMENT_SPREAD) {
        const name = node.name.value;
        if (visited.has(name)) continue;
        visited.add(name);
        collect(fragments[name].selectionSet);
      } else {
        if (node.kind === Kind.FIELD) fields.add(node.name.value);
        collect(node.selectionSet);
      }
    }
  }
  for (const node of fieldNodes) collect(node.selectionSet);
  return fields;
}

@Resolver()
export class AppResolver {
  constructor(private readonly db: PrismaService) {}

  @Query('ping')
  ping() {
    return 'pong';
  }

  @Query('user')
  async user(@Args('name') name: string, @Info() info: GraphQLResolveInfo) {
    const [user] = await this.db.$queryRaw<unknown[]>(
      statement(name, selectedFields(info)),
    );
    return user ?? null;
  }
}
