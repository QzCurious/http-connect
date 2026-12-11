# Deferred Ideas

These ideas are outside the current `http-connect` surface. They should not shape the package interface or active docs unless they are deliberately pulled back into scope.

## Authoring Composition

Future authoring helpers may reduce repetition, but they should compile into the same explicit Endpoint Contract before execution.

- Request fragments for repeated `params`, `query`, `headers`, `encodeAs`, or `body` declarations.
- Response fragments for shared headers, decoders, body schemas, or common Response Shapes.
- Endpoint bundles for repeated endpoint families or shared response sets.

Composition should remain an authoring convenience. It should not create hidden runtime behavior, hidden inheritance chains, or ambiguous ownership of HTTP semantics.

## Bound Stages

Bound stages could supply deterministic defaults if callers need derived request values before execution.

- Shared defaults for `params`, `query`, `headers`, or `body`.
- Typed context used while producing request values.
- Middleware-like request lifecycle behavior around execution.
- Higher-level transport configuration beyond the configured fetch function and URL prefix.

If introduced, these concerns should remain outside the Endpoint Contract.

If a bound stage supplies defaults or derives values from context, it could produce a schema-shaped, transport-neutral Call Input for request preparation. Raw context would stay in the bound stage.

## Contract Vocabulary

Potential contract extensions include:

- a typed cookie section
- explicit omission of an entire declared Call Input section
- dedicated response media-type metadata, alongside correlated headers and bodies
- a status-less Response Shape that matches any HTTP response status
- `TRACE` in the HTTP method vocabulary

## Transport Extensions

Future extensions to the Fetch transport may include:

- response codec key extensions beyond the fixed built-in `decodeAs` keys

