// Small JSON Schema validator: covers the keywords our schema uses, with readable errors.
export function validate(schema, value, path = "$") {
  const errors = [];
  const t = schema.type;
  const typeOf = (v) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);

  if (t === "integer") {
    if (typeof value !== "number" || !Number.isInteger(value)) return [`${path}: expected integer, got ${JSON.stringify(value)}`];
  } else if (t && typeOf(value) !== t) {
    return [`${path}: expected ${t}, got ${typeOf(value)}`];
  }

  if (schema.enum && !schema.enum.includes(value))
    errors.push(`${path}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`);

  if (typeof value === "string") {
    if (schema.minLength != null && value.length < schema.minLength) errors.push(`${path}: shorter than ${schema.minLength} characters`);
    if (schema.maxLength != null && value.length > schema.maxLength) errors.push(`${path}: longer than ${schema.maxLength} characters (${value.length})`);
  }
  if (typeof value === "number") {
    if (schema.minimum != null && value < schema.minimum) errors.push(`${path}: must be >= ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) errors.push(`${path}: must be <= ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) errors.push(`${path}: needs at least ${schema.minItems} items, got ${value.length}`);
    if (schema.maxItems != null && value.length > schema.maxItems) errors.push(`${path}: allows at most ${schema.maxItems} items, got ${value.length}`);
    if (schema.items) value.forEach((v, i) => errors.push(...validate(schema.items, v, `${path}[${i}]`)));
  }
  if (t === "object" && value) {
    for (const k of schema.required || []) if (!(k in value)) errors.push(`${path}.${k}: is required`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties?.[k]) errors.push(...validate(schema.properties[k], v, `${path}.${k}`));
      else if (schema.additionalProperties === false) errors.push(`${path}.${k}: unexpected property`);
    }
  }
  return errors;
}

// Parse a model reply. Tolerates ```json fences but nothing else.
export function parseAndValidate(schema, text) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let data;
  try {
    data = JSON.parse(cleaned);
  } catch (e) {
    return { ok: false, data: null, parsed: false, errors: [`reply is not valid JSON (${e.message})`] };
  }
  const errors = validate(schema, data);
  return { ok: errors.length === 0, data, parsed: true, errors };
}
