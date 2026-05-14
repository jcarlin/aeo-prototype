import { type ZodTypeAny, z } from "zod";

/**
 * Minimal zod-to-JSON-Schema converter sized for the shapes used in this
 * codebase: objects, strings, numbers, booleans, arrays, enums, and unions of
 * literals. Avoids the large `zod-to-json-schema` dep. Extend the switch as
 * new shapes are needed.
 */
export function zodToJsonSchema(schema: ZodTypeAny): Record<string, unknown> {
  const def = schema._def as { typeName: string; [k: string]: unknown };
  switch (def["typeName"]) {
    case z.ZodFirstPartyTypeKind.ZodString: {
      return { type: "string" };
    }
    case z.ZodFirstPartyTypeKind.ZodNumber: {
      return { type: "number" };
    }
    case z.ZodFirstPartyTypeKind.ZodBoolean: {
      return { type: "boolean" };
    }
    case z.ZodFirstPartyTypeKind.ZodArray: {
      const inner = (def["type"] ?? def["schema"]) as ZodTypeAny;
      return { type: "array", items: zodToJsonSchema(inner) };
    }
    case z.ZodFirstPartyTypeKind.ZodEnum: {
      const values = (def["values"] as readonly string[]) ?? [];
      return { type: "string", enum: [...values] };
    }
    case z.ZodFirstPartyTypeKind.ZodLiteral: {
      const value = def["value"] as string | number | boolean;
      return { const: value };
    }
    case z.ZodFirstPartyTypeKind.ZodOptional:
    case z.ZodFirstPartyTypeKind.ZodNullable: {
      const inner = def["innerType"] as ZodTypeAny;
      return zodToJsonSchema(inner);
    }
    case z.ZodFirstPartyTypeKind.ZodObject: {
      const shape = (def["shape"] as () => Record<string, ZodTypeAny>)();
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [key, val] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(val);
        if (!val.isOptional()) required.push(key);
      }
      const result: Record<string, unknown> = {
        type: "object",
        properties,
        additionalProperties: false,
      };
      if (required.length > 0) result["required"] = required;
      return result;
    }
    case z.ZodFirstPartyTypeKind.ZodRecord: {
      return { type: "object", additionalProperties: true };
    }
    case z.ZodFirstPartyTypeKind.ZodUnion: {
      const options = (def["options"] as readonly ZodTypeAny[]) ?? [];
      return { anyOf: options.map((o) => zodToJsonSchema(o)) };
    }
    case z.ZodFirstPartyTypeKind.ZodAny:
    case z.ZodFirstPartyTypeKind.ZodUnknown: {
      return {};
    }
    default: {
      return {};
    }
  }
}
