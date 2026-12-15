// @ts-check
import { CliError } from '../lib/log.js'
import { logicBanner } from '../logic/layout.js'
import { sdkManifest } from '../logic/manifest.js'
import { OUT, assertIdentifier } from './util.js'

/**
 * @typedef {{ kind: 'bool' | 'i32' | 'i64' | 'f64' | 'string' | 'str' }} AbiScalar
 * @typedef {AbiScalar
 *   | { kind: 'option', inner: AbiType }
 *   | { kind: 'vec', inner: AbiType }
 *   | { kind: 'result', ok: AbiType, err: string }
 *   | { kind: 'record', name: string }
 *   | { kind: 'enum', name: string }} AbiType
 * @typedef {{ name: string, ty: AbiType }} AbiField
 * @typedef {{ name: string, kind: 'constructor' | 'ref' | 'mut', args: AbiField[], ret: AbiType | null }} AbiMethod
 * @typedef {{ name: string, methods: AbiMethod[] }} AbiObject
 * @typedef {{ name: string, args: AbiField[], ret: AbiType | null }} AbiFunction
 * @typedef {{ name: string, fields: AbiField[] }} AbiStruct
 * @typedef {{ name: string, fields: AbiField[] }} AbiVariant
 * @typedef {{ name: string, variants: AbiVariant[], error: boolean }} AbiEnum
 * @typedef {{ functions: AbiFunction[], structs: AbiStruct[], enums: AbiEnum[], objects: AbiObject[] }} Abi
 *
 * @typedef {{ name: string, camel: string, ty: AbiType }} Named
 * @typedef {{
 *   feature: string,
 *   camelFeature: string,
 *   store: string,
 *   state: string,
 *   action: string,
 *   effect: string,
 *   load: string,
 *   inputs: (Named & { getter: string })[],
 *   fields: Named[],
 *   actions: { variant: string, method: string, swiftCase: string, factory: string, fields: Named[] }[],
 *   effects: { variant: string, method: string, swiftCase: string, fields: Named[] }[],
 * }} StoreModel
 */

/**
 * View models and repository interfaces for every `*Store` in the ABI.
 * Screens call these directly. Repository implementations stay in the app.
 * @param {Abi} abi
 * @returns {{ path: string, content: string }[]}
 */
/**
 * Feature folder for a store. iOS keeps the PascalCase prefix (`Settings`).
 * Android and web lowercase it (`settings`).
 * @param {StoreModel} store
 */
function featureDir(store) {
  return store.feature.toLowerCase()
}

export function viewModelOutputs(abi) {
  const stores = storesFromAbi(abi)
  if (stores.length === 0) return []
  const header = `// ${logicBanner(sdkManifest().version)}\n`
  return [
    ...stores.flatMap((store) => {
      const folder = featureDir(store)
      return [
        { path: `apps/ios/App/Features/${store.feature}/${store.feature}ViewModel.swift`, content: header + swiftStore(store) },
        { path: `apps/android/app/src/main/kotlin/app/features/${folder}/${store.feature}ViewModel.kt`, content: header + kotlinStore(store, folder) },
        { path: `apps/web/src/features/${folder}/${store.camelFeature}ViewModel.ts`, content: header + typescriptStore(store) },
      ]
    }),
    { path: `${OUT.webGenerated}/hydrated.ts`, content: header + hydrated() },
  ]
}

/**
 * @param {Abi} abi
 * @returns {StoreModel[]}
 */
export function storesFromAbi(abi) {
  return abi.objects.filter((object) => object.name.endsWith('Store')).map((object) => storeFromObject(object, abi))
}

/**
 * @param {AbiObject} object
 * @param {Abi} abi
 * @returns {StoreModel}
 */
function storeFromObject(object, abi) {
  const where = object.name
  const feature = object.name.slice(0, -'Store'.length)
  if (!feature) throw new CliError(`${where}: a store name needs a feature in front of Store`)
  const camelFeature = camel(snake(feature))
  assertIdentifier(camelFeature, where)

  const methods = new Map(object.methods.map((method) => [method.name, method]))
  for (const name of ['new', 'state', 'dispatch']) {
    if (!methods.has(name)) throw new CliError(`${where}: a view model store exports new, state, and dispatch`)
  }
  for (const method of object.methods) {
    if (method.name !== 'new' && method.name !== 'state' && method.name !== 'dispatch') {
      throw new CliError(`${where}: a view model store exports new, state, and dispatch, and nothing else (${method.name})`)
    }
  }

  const ctor = /** @type {AbiMethod} */ (methods.get('new'))
  if (ctor.kind !== 'constructor') throw new CliError(`${where}: new is the constructor`)
  for (const arg of ctor.args) {
    if (arg.ty.kind !== 'option') {
      throw new CliError(`${where}: new argument ${arg.name} must be Option. Stored input is missing until the repository has it.`)
    }
  }

  const stateMethod = /** @type {AbiMethod} */ (methods.get('state'))
  if (stateMethod.args.length || stateMethod.ret?.kind !== 'record') {
    throw new CliError(`${where}: state() takes no arguments and returns a record`)
  }
  const stateName = stateMethod.ret.name
  const state = abi.structs.find((item) => item.name === stateName)
  if (!state) throw new CliError(`${where}: state() returns ${stateName}, which is not a public record`)

  const dispatch = /** @type {AbiMethod} */ (methods.get('dispatch'))
  if (dispatch.args.length !== 1 || dispatch.args[0].ty.kind !== 'enum' || dispatch.ret?.kind !== 'vec' || dispatch.ret.inner.kind !== 'enum') {
    throw new CliError(`${where}: dispatch takes one action enum and returns Vec of an effect enum`)
  }
  const actionName = dispatch.args[0].ty.name
  const effectName = dispatch.ret.inner.name
  const action = abi.enums.find((item) => item.name === actionName)
  const effect = abi.enums.find((item) => item.name === effectName)
  if (!action) throw new CliError(`${where}: dispatch takes ${actionName}, which is not a public enum`)
  if (!effect) throw new CliError(`${where}: dispatch returns ${effectName}, which is not a public enum`)

  const loadName = `${snake(feature)}_load`
  const load = abi.functions.find((fn) => fn.name === loadName)
  if (!load || !sameFields(load.args, ctor.args)) {
    throw new CliError(`${where}: needs pub fn ${loadName} with the same arguments as new, for the snapshot before storage has loaded`)
  }

  const inputs = ctor.args.map((arg) => named(arg, where))
  return {
    feature,
    camelFeature,
    store: object.name,
    state: stateName,
    action: actionName,
    effect: effectName,
    load: camel(loadName),
    inputs: inputs.map((input) => ({ ...input, getter: `get${pascal(input.camel)}` })),
    fields: state.fields.map((field) => named(field, where)),
    actions: action.variants.map((variant) => {
      const factoryName = snake(variant.name)
      const factory = abi.functions.find((fn) => fn.name === factoryName)
      if (!factory || factory.ret?.kind !== 'enum' || factory.ret.name !== actionName || !sameFields(factory.args, variant.fields)) {
        throw new CliError(`${actionName}::${variant.name} needs pub fn ${factoryName}(...) -> ${actionName}. Web cannot construct a data-carrying action.`)
      }
      const method = camel(factoryName)
      assertIdentifier(method, `${where} action`)
      return { variant: variant.name, method, swiftCase: lowerFirst(variant.name), factory: method, fields: variant.fields.map((field) => named(field, where)) }
    }),
    effects: effect.variants.map((variant) => {
      const method = camel(snake(variant.name))
      assertIdentifier(method, `${where} effect`)
      return { variant: variant.name, method, swiftCase: lowerFirst(variant.name), fields: variant.fields.map((field) => named(field, where)) }
    }),
  }
}

/**
 * @param {AbiField} field
 * @param {string} where
 * @returns {Named}
 */
function named(field, where) {
  const camelName = camel(field.name)
  assertIdentifier(camelName, where)
  return { name: field.name, camel: camelName, ty: field.ty }
}

/**
 * @param {AbiField[]} left
 * @param {AbiField[]} right
 */
function sameFields(left, right) {
  if (left.length !== right.length) return false
  return left.every((field, index) => field.name === right[index].name && JSON.stringify(field.ty) === JSON.stringify(right[index].ty))
}

/** `format_greeting` becomes `formatGreeting`, matching UniFFI and the wasm glue. @param {string} name */
function camel(name) {
  let out = ''
  let upper = false
  for (const ch of name) {
    if (ch === '_') upper = true
    else if (upper) {
      out += ch.toUpperCase()
      upper = false
    } else out += ch
  }
  return out
}

/** `SelectAppearance` becomes `select_appearance`. @param {string} name */
function snake(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
}

/** @param {string} name */
const pascal = (name) => name[0].toUpperCase() + name.slice(1)

/** UniFFI lowercases the first letter of a Swift enum case. @param {string} name */
const lowerFirst = (name) => name[0].toLowerCase() + name.slice(1)

/** Record and enum names used by a type. @param {AbiType} ty @param {Set<string>} [out] */
function definedTypes(ty, out = new Set()) {
  if (ty.kind === 'record' || ty.kind === 'enum') out.add(ty.name)
  else if (ty.kind === 'option' || ty.kind === 'vec') definedTypes(ty.inner, out)
  else if (ty.kind === 'result') definedTypes(ty.ok, out)
  return out
}

/**
 * @param {AbiType} ty
 * @param {'swift' | 'kotlin' | 'ts'} lang
 */
function typeName(ty, lang) {
  switch (ty.kind) {
    case 'bool':
      return lang === 'ts' ? 'boolean' : lang === 'kotlin' ? 'Boolean' : 'Bool'
    case 'i32':
      return lang === 'ts' ? 'number' : lang === 'kotlin' ? 'Int' : 'Int32'
    case 'i64':
      return lang === 'ts' ? 'bigint' : lang === 'kotlin' ? 'Long' : 'Int64'
    case 'f64':
      return lang === 'ts' ? 'number' : lang === 'kotlin' ? 'Double' : 'Double'
    case 'string':
    case 'str':
      return lang === 'ts' ? 'string' : 'String'
    case 'option': {
      const inner = typeName(ty.inner, lang)
      if (lang === 'ts') return `${inner.includes('|') ? `(${inner})` : inner} | null`
      return `${inner}?`
    }
    case 'vec': {
      const inner = typeName(ty.inner, lang)
      if (lang === 'ts') return `${inner.includes('|') ? `(${inner})` : inner}[]`
      if (lang === 'kotlin') return `List<${inner}>`
      return `[${inner}]`
    }
    case 'record':
    case 'enum':
      return ty.name
    case 'result':
      throw new CliError('view models do not publish Result values. Map the error in the store.')
    default:
      throw new CliError('view models received a type the ABI does not describe')
  }
}

/** @param {StoreModel} store */
function swiftStore(store) {
  const inputs = store.inputs.map((input) => `    var ${input.camel}: ${typeName(input.ty, 'swift')} { get }`).join('\n')
  const effects = store.effects
    .map((effect) => {
      const params = effect.fields.map((field) => `${field.camel}: ${typeName(field.ty, 'swift')}`).join(', ')
      return `    func ${effect.method}(${params})`
    })
    .join('\n')
  const fields = store.fields.map((field) => `    var ${field.camel}: ${typeName(field.ty, 'swift')} { snapshot.${field.camel} }`).join('\n\n')
  const ctorArgs = store.inputs.map((input) => `${input.camel}: repository.${input.camel}`).join(', ')
  const actions = store.actions
    .map((action) => {
      const params = action.fields.map((field) => `${field.camel}: ${typeName(field.ty, 'swift')}`).join(', ')
      const call = action.fields.map((field) => `${field.camel}: ${field.camel}`).join(', ')
      const arms = store.effects
        .map((effect) => {
          const bindings = effect.fields.map((field) => field.camel).join(', ')
          const args = effect.fields.map((field) => `${field.camel}: ${field.camel}`).join(', ')
          const pattern = bindings ? `let .${effect.swiftCase}(${bindings})` : `.${effect.swiftCase}`
          return `            case ${pattern}:\n                repository.${effect.method}(${args})`
        })
        .join('\n')
      const perform = store.effects.length
        ? `        for effect in effects {\n            switch effect {\n${arms}\n            }\n        }\n`
        : ''
      return `
    func ${action.method}(${params}) {
        let effects = store.dispatch(action: App.${action.factory}(${call}))
        snapshot = store.state()
${perform}    }`
    })
    .join('\n')
  return `import Observation

/// Owns the Rust ${store.feature} store, publishes its snapshot, and performs its effects.
/// The repository interface is generated with it. Implementations stay in the app.
protocol ${store.feature}Repository: AnyObject {
${inputs}${inputs && effects ? '\n' : ''}${effects}
}

@Observable
final class ${store.feature}ViewModel {
    @ObservationIgnored private let repository: any ${store.feature}Repository
    @ObservationIgnored private let store: ${store.store}
    private var snapshot: ${store.state}

    init(repository: any ${store.feature}Repository) {
        self.repository = repository
        let store = ${store.store}(${ctorArgs})
        self.store = store
        self.snapshot = store.state()
    }

${fields}${actions}
}
`
}

/**
 * UniFFI writes a flat enum as `enum class` with shouty snake-case constants (`Nop` → `NOP`).
 * An enum that carries data is a sealed class, and `is Type.Variant` matches those.
 * @param {StoreModel} store
 * @param {StoreModel['effects'][number]} effect
 */
function kotlinEffectArm(store, effect) {
  const args = effect.fields.map((field) => `effect.${field.camel}`).join(', ')
  const flat = store.effects.every((item) => item.fields.length === 0)
  if (flat) {
    const name = effect.variant.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()
    return `                    ${store.effect}.${name} -> repository.${effect.method}(${args})`
  }
  return `                    is ${store.effect}.${effect.variant} -> repository.${effect.method}(${args})`
}

/**
 * @param {StoreModel} store
 * @param {string} folder
 */
function kotlinStore(store, folder) {
  const uiFields = store.fields.map((field) => `    val ${field.camel}: ${typeName(field.ty, 'kotlin')},`).join('\n')
  const copy = store.fields.map((field) => `    ${field.camel} = state.${field.camel},`).join('\n')
  const reads = store.inputs.map((input) => `    val ${input.camel}: Flow<${typeName(input.ty, 'kotlin')}>`).join('\n')
  const writes = store.effects
    .map((effect) => {
      const params = effect.fields.map((field) => `${field.camel}: ${typeName(field.ty, 'kotlin')}`).join(', ')
      return `    suspend fun ${effect.method}(${params})`
    })
    .join('\n')
  const seedReads = store.inputs.map((input) => `            val ${input.camel} = repository.${input.camel}.first()`).join('\n')
  const seedArgs = store.inputs.map((input) => input.camel).join(', ')
  const seed = store.inputs.length
    ? `        store ?: run {
${seedReads}
            ${store.store}(${seedArgs}).also {
                store = it
                snapshot.value = ${store.camelFeature}UiState(it.state())
            }
        }`
    : `        store ?: ${store.store}().also {
            store = it
            snapshot.value = ${store.camelFeature}UiState(it.state())
        }`
  const referenced = new Set([store.effect, store.state, store.store])
  const extraImports = []
  for (const field of [...store.fields, ...store.actions.flatMap((action) => action.fields), ...store.effects.flatMap((effect) => effect.fields), ...store.inputs]) {
    for (const name of definedTypes(field.ty)) {
      if (referenced.has(name)) continue
      referenced.add(name)
      extraImports.push(`import app.generated.${name}`)
    }
  }
  const nulls = store.inputs.map(() => 'null').join(', ')
  const actions = store.actions
    .map((action) => {
      const params = action.fields.map((field) => `${field.camel}: ${typeName(field.ty, 'kotlin')}`).join(', ')
      const call = action.fields.map((field) => field.camel).join(', ')
      const arms = store.effects
        .map((effect) => kotlinEffectArm(store, effect))
        .join('\n')
      const perform = store.effects.length
        ? `
            effects.forEach { effect ->
                when (effect) {
${arms}
                }
            }`
        : ''
      return `
    fun ${action.method}(${params}) {
        viewModelScope.launch {
            val current = seed()
            val effects = current.dispatch(app.generated.${action.factory}(${call}))
            snapshot.value = ${store.camelFeature}UiState(current.state())${perform}
        }
    }`
    })
    .join('\n')
  const flowImports = store.inputs.length
    ? `import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
`
    : ''
  return `package app.features.${folder}

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.generated.${store.effect}
import app.generated.${store.state}
import app.generated.${store.store}
import app.generated.${store.load}
${extraImports.length ? `${extraImports.join('\n')}\n` : ''}import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
${flowImports}import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

data class ${store.feature}UiState(
${uiFields}
)

/** Stores the raw values ${store.feature} effects name. Implementations stay in the app. */
interface ${store.feature}Repository {
${reads}${reads && writes ? '\n' : ''}${writes}
}

/** Owns the Rust ${store.feature} store, publishes its snapshot, and performs its effects. */
class ${store.feature}ViewModel(private val repository: ${store.feature}Repository) : ViewModel() {
    private var store: ${store.store}? = null
    private val gate = Mutex()
    private val snapshot = MutableStateFlow(${store.camelFeature}UiState(${store.load}(${nulls})))
    val uiState: StateFlow<${store.feature}UiState> = snapshot.asStateFlow()

    private suspend fun seed(): ${store.store} = gate.withLock {
${seed}
    }
${actions}

    override fun onCleared() {
        store?.destroy()
        store = null
    }
}

private fun ${store.camelFeature}UiState(state: ${store.state}) = ${store.feature}UiState(
${copy}
)
`
}

/** @param {StoreModel} store */
function typescriptStore(store) {
  const unitEffects = store.effects.length > 0 && store.effects.every((effect) => effect.fields.length === 0)
  const valueImports = [...new Set([
    store.store,
    store.load,
    ...store.actions.map((action) => action.factory),
    ...(unitEffects ? [store.effect] : []),
  ])].sort()
  const typeOnly = [
    ...new Set([
      store.action,
      store.effect,
      ...[...store.fields, ...store.actions.flatMap((action) => action.fields), ...store.effects.flatMap((effect) => effect.fields)].flatMap((field) => [...definedTypes(field.ty)]),
    ]),
  ]
    .filter((name) => !valueImports.includes(name))
    .sort()
  const typeImports = [...valueImports, ...typeOnly.map((name) => `type ${name}`)]
  const reads = store.inputs.map((input) => `  ${input.getter}(): Promise<${typeName(input.ty, 'ts')}>`).join('\n')
  const writes = store.effects
    .map((effect) => {
      const params = effect.fields.map((field) => `${field.camel}: ${typeName(field.ty, 'ts')}`).join(', ')
      return `  ${effect.method}(${params}): Promise<void>`
    })
    .join('\n')
  const queries = store.inputs
    .map((input) => {
      const name = `${store.camelFeature}${pascal(input.camel)}Query`
      return `export const ${name} = (repository: ${store.feature}Repository) =>
  queryOptions({
    queryKey: ['${store.camelFeature}', '${input.camel}'] as const,
    queryFn: () => repository.${input.getter}(),
    staleTime: Infinity,
  })`
    })
    .join('\n\n')
  const handleFields = store.fields.map((field) => `  ${field.camel}: ${typeName(field.ty, 'ts')}`).join('\n')
  const copyFields = store.fields.map((field) => `  let ${field.camel} = store.state().${field.camel}`).join('\n')
  const publish = store.fields.map((field) => `      ${field.camel} = next.${field.camel}`).join('\n')
  const handleReturn = store.fields
    .map((field) => `    get ${field.camel}() {\n      return ${field.camel}\n    },`)
    .join('\n')
  const ctorParams = store.inputs.map((input) => `${input.camel}: ${typeName(input.ty, 'ts')}`).join(', ')
  const ctorPass = store.inputs.map((input) => input.camel).join(', ')
  const arms = store.effects
    .map((effect) => {
      if (unitEffects) {
        return `      case ${store.effect}.${effect.variant}: {
        await repository.${effect.method}()
        break
      }`
      }
      const locals = effect.fields
        .map((field) => `        const ${field.camel} = effect.${field.camel}\n        if (${field.camel} == null) throw new Error('${store.effect}.${effect.variant} is missing ${field.camel}')`)
        .join('\n')
      const args = effect.fields.map((field) => field.camel).join(', ')
      return `      case '${effect.variant}': {
${locals}
        await repository.${effect.method}(${args})
        break
      }`
    })
    .join('\n')
  const refresh = store.inputs
    .map((input) => {
      const name = `${store.camelFeature}${pascal(input.camel)}Query`
      return `  queryClient.setQueryData(${name}(repository).queryKey, await repository.${input.getter}())`
    })
    .join('\n')
  const queryHooks = store.inputs
    .map((input) => {
      const name = `${store.camelFeature}${pascal(input.camel)}Query`
      const local = input.camel
      return `  const ${local}Query = useQuery(${name}(repository))`
    })
    .join('\n')
  const readyTerms = ['hydrated', ...store.inputs.map((input) => `${input.camel}Query.isSuccess`)]
  const createArgs = store.inputs.map((input) => `${input.camel}Query.data ?? null`).join(', ')
  const subscriptions = store.fields
    .map((field) => {
      return `  const ${field.camel} = useSyncExternalStore(
    subscribe,
    () => handle.current?.${field.camel} ?? ${store.load}(${store.inputs.map(() => 'null').join(', ')}).${field.camel},
    () => ${store.load}(${store.inputs.map(() => 'null').join(', ')}).${field.camel},
  )`
    })
    .join('\n\n')
  const actionFns = store.actions
    .map((action) => {
      const params = action.fields.map((field) => `${field.camel}: ${typeName(field.ty, 'ts')}`).join(', ')
      const call = action.fields.map((field) => field.camel).join(', ')
      const clientArg = store.inputs.length ? 'queryClient, ' : ''
      return `    ${action.method}: (${params}) => {
      const action = ${action.factory}(${call})
      const current = handle.current
      if (!current) return perform${store.feature}Action(${clientArg}repository, action)
      return performEffects(${clientArg}repository, current.dispatch(action))
    },`
    })
    .join('\n')
  const returned = store.fields.map((field) => `    ${field.camel},`).join('\n')
  const readInputs = store.inputs.map((input) => `await repository.${input.getter}()`).join(', ')
  const queryImport = store.inputs.length
    ? `import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'\n`
    : ''
  const effectSwitch = unitEffects ? 'effect' : 'effect.tag'
  const effectDetail = unitEffects ? 'String(effect)' : 'effect.tag'
  const clientParam = store.inputs.length ? 'queryClient: QueryClient, ' : ''
  const clientArg = store.inputs.length ? 'queryClient, ' : ''
  const queryClientLine = store.inputs.length ? '  const queryClient = useQueryClient()\n' : ''
  return `${queryImport}import { useRouteContext } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ${typeImports.join(', ')} } from '#/generated/logic/logic'
import { useHydrated } from '#/generated/hydrated'

/** Stores the raw values ${store.feature} effects name. Implementations stay in the app. */
export interface ${store.feature}Repository {
${reads}${reads && writes ? '\n' : ''}${writes}
}

${queries}

interface ${store.feature}Handle {
${handleFields}
  subscribe: (listener: () => void) => () => void
  dispatch: (action: ${store.action}) => ${store.effect}[]
  free: () => void
}

function create${store.feature}Handle(${ctorParams}): ${store.feature}Handle {
  const store = new ${store.store}(${ctorPass})
${copyFields}
  const listeners = new Set<() => void>()
  return {
${handleReturn}
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    dispatch(action) {
      const effects = store.dispatch(action)
      const next = store.state()
${publish}
      for (const listener of listeners) listener()
      return effects
    },
    free() {
      store.free()
    },
  }
}

async function performEffects(${clientParam}repository: ${store.feature}Repository, effects: ${store.effect}[]) {
  for (const effect of effects) {
    switch (${effectSwitch}) {
${arms}
      default:
        throw new Error(\`Unhandled ${store.camelFeature} effect: \${${effectDetail}}\`)
    }
  }
${refresh}
}

/** Runs one action outside the screen, for tests and for a hook that has no store yet. */
export async function perform${store.feature}Action(${clientParam}repository: ${store.feature}Repository, action: ${store.action}) {
  const store = new ${store.store}(${readInputs})
  const effects = store.dispatch(action)
  store.free()
  await performEffects(${clientArg}repository, effects)
}

const subscribeToNothing = () => () => {}

/** State and actions for the ${store.feature} screen. */
export function use${store.feature}ViewModel() {
  const { container } = useRouteContext({ from: '__root__' })
  const repository = container.${store.camelFeature}Repository
${queryClientLine}${queryHooks}
  const hydrated = useHydrated()
  // The server has no storage. The store is created only after hydration, from the stored input.
  const ready = ${readyTerms.join(' && ')}
  const handle = useRef<${store.feature}Handle | null>(null)
  // Development remounts effects. The store is created in the effect so that replay
  // frees the first store and installs a live one before the screen reads it.
  const [generation, setGeneration] = useState(0)

  useEffect(() => {
    if (!ready || handle.current != null) return
    const store = create${store.feature}Handle(${createArgs})
    handle.current = store
    setGeneration((value) => value + 1)
    return () => {
      store.free()
      if (handle.current === store) handle.current = null
    }
  }, [ready${store.inputs.map((input) => `, ${input.camel}Query.data`).join('')}])

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const current = handle.current
      if (!current) return subscribeToNothing()
      return current.subscribe(onStoreChange)
    },
    [generation],
  )

${subscriptions}

  return {
${returned}
${actionFns}
  }
}
`
}

function hydrated() {
  return `import { useSyncExternalStore } from 'react'

const subscribeToNothing = () => () => {}

/** False while the page is rendering on the server and hydrating, true afterwards. */
export function useHydrated() {
  return useSyncExternalStore(subscribeToNothing, () => true, () => false)
}
`
}
