import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { validateApi } from '../src/codegen/api.js'
import { rustTask } from '../src/codegen/api/rust.js'
import { generate } from '../src/codegen/index.js'
import { CliError } from '../src/lib/log.js'
import { withApiModule } from '../src/logic/orchestrate.js'
import { editJson, outputOf, tempProject, writeJson } from './helpers.js'

const HN = {
  openapi: '3.1.0',
  info: { title: 'HN', version: '1.0.0' },
  paths: {
    '/stories': {
      get: {
        operationId: 'listStories',
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: { type: 'array', items: { $ref: '#/components/schemas/Story' } },
              },
            },
          },
        },
      },
    },
    '/stories/{id}': {
      get: {
        operationId: 'getStory',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Story' },
              },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Story: {
        type: 'object',
        required: ['id', 'title'],
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          score: { type: 'integer' },
        },
      },
    },
  },
}

/** Writes one task file. Slices hold paths and schemas; make gen adds the OpenAPI envelope. */
function writeSlice(dir, name, api) {
  const folder = path.join(dir, 'contracts', 'api')
  mkdirSync(folder, { recursive: true })
  writeJson(path.join(folder, name), { paths: api.paths ?? {}, components: api.components ?? {} })
}

function projectWithApi(api = HN, name = 'stories.json') {
  const dir = tempProject()
  writeSlice(dir, name, api)
  editJson(path.join(dir, 'contracts', 'config.json'), (config) => {
    config.values = {
      apiBaseUrl: {
        type: 'url',
        description: 'Backend API.',
        development: 'http://localhost:8080',
        staging: 'https://staging.example.com',
        production: 'https://api.example.com',
      },
    }
  })
  return dir
}

test('missing contracts/api produces no API outputs', () => {
  const paths = generate(tempProject()).map((o) => o.path)
  assert.equal(paths.some((p) => p.startsWith('logic/src/api/')), false)
})

test('HN OpenAPI fixture generates Story and list/get functions in the shared crate', () => {
  const outputs = generate(projectWithApi())
  const rust = outputOf(outputs, 'logic/src/api/stories.rs')
  assert.match(rust, /pub struct Story/)
  assert.match(rust, /pub id: String/)
  assert.match(rust, /pub score: Option<i64>/)
  assert.match(rust, /pub async fn list_stories\(\)/)
  assert.match(rust, /pub async fn get_story\(id: String\)/)
  assert.match(rust, /sdk::http::get\("\/stories\/\{id\}"\)/)
  assert.match(rust, /path_param\("id", wire\(&id\)\)/)
  assert.match(outputOf(outputs, 'logic/src/api/mod.rs'), /pub mod stories;/)
  assert.equal(outputs.some((file) => /\.(swift|kt|ts)$/.test(file.path) && file.path.includes('/api/')), false)
})

test('HTTP calls go through sdk::http, not a client in the task file', () => {
  const rust = outputOf(generate(projectWithApi()), 'logic/src/api/stories.rs')
  assert.match(rust, /crate::sdk::http::get/)
  assert.equal(rust.includes('URLSession'), false)
  assert.equal(rust.includes('HttpURLConnection'), false)
  assert.equal(rust.includes('fetch('), false)
})

test('a path with a space is rejected', () => {
  assert.throws(
    () => validateApi({ ...HN, paths: { '/my items': HN.paths['/stories'] } }),
    (error) => error instanceof CliError && /not valid in a URL path/.test(error.message),
  )
})

test('task files without apiBaseUrl generate models only', () => {
  const dir = tempProject()
  writeSlice(dir, 'stories.json', HN)
  const outputs = generate(dir)
  const rust = outputOf(outputs, 'logic/src/api/stories.rs')
  assert.match(rust, /pub struct Story/)
  assert.equal(rust.includes('sdk::http'), false)
  assert.equal(rust.includes('pub async fn'), false)
})

test('missing operationId is rejected', () => {
  assert.throws(
    () =>
      validateApi({
        openapi: '3.1.0',
        info: { title: 'X', version: '1' },
        paths: { '/x': { get: { responses: { '200': { content: { 'application/json': { schema: { type: 'string' } } } } } } } },
      }),
    (error) => {
      assert.ok(error instanceof CliError)
      assert.match(error.message, /operationId/)
      return true
    },
  )
})

test('bad $ref is rejected', () => {
  assert.throws(
    () =>
      validateApi({
        openapi: '3.1.0',
        info: { title: 'X', version: '1' },
        paths: {
          '/x': {
            get: {
              operationId: 'getX',
              responses: {
                '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Missing' } } } },
              },
            },
          },
        },
        components: { schemas: {} },
      }),
    (error) => {
      assert.ok(error instanceof CliError)
      assert.match(error.message, /does not exist/)
      return true
    },
  )
})

test('oneOf is rejected', () => {
  assert.throws(
    () =>
      validateApi({
        openapi: '3.1.0',
        info: { title: 'X', version: '1' },
        components: {
          schemas: {
            Item: { type: 'object', properties: { value: { oneOf: [{ type: 'string' }, { type: 'integer' }] } } },
          },
        },
      }),
    (error) => {
      assert.ok(error instanceof CliError)
      assert.match(error.message, /oneOf/)
      return true
    },
  )
})

test('array path and query parameters are rejected', () => {
  assert.throws(
    () =>
      validateApi({
        openapi: '3.1.0',
        info: { title: 'X', version: '1' },
        paths: {
          '/x': {
            get: {
              operationId: 'listX',
              parameters: [{ name: 'tags', in: 'query', schema: { type: 'array', items: { type: 'string' } } }],
              responses: { '200': { content: { 'application/json': { schema: { type: 'string' } } } } },
            },
          },
        },
      }),
    (error) => {
      assert.ok(error instanceof CliError)
      assert.match(error.message, /no arrays/)
      return true
    },
  )
})

test('204 generates an empty response and integers are i64', () => {
  const dir = projectWithApi({
    openapi: '3.1.0',
    info: { title: 'X', version: '1' },
    paths: {
      '/items/{id}': {
        delete: {
          operationId: 'deleteItem',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '204': {} },
        },
      },
    },
    components: {
      schemas: {
        Item: {
          type: 'object',
          required: ['createdAt'],
          properties: { createdAt: { type: 'integer' } },
        },
      },
    },
  }, 'items.json')
  const outputs = generate(dir)
  const rust = outputOf(outputs, 'logic/src/api/items.rs')
  assert.match(rust, /pub async fn delete_item\(id: String\) -> Result<\(\), crate::sdk::SdkError>/)
  assert.match(rust, /\.send_empty\(\)/)
  assert.match(rust, /#\[serde\(rename = "createdAt"\)\]/)
  assert.match(rust, /pub created_at: i64/)
})

test('removing the task files stops producing API files', () => {
  const dir = projectWithApi()
  const withApi = generate(dir).map((o) => o.path)
  assert.ok(withApi.some((p) => p.endsWith('logic/src/api/stories.rs')))

  rmSync(path.join(dir, 'contracts', 'api'), { recursive: true })
  const withoutApi = generate(dir).map((o) => o.path)
  assert.equal(withoutApi.some((p) => p.includes('/api/')), false)
})

test('a shared schema in common.json is visible to a task file', () => {
  const dir = tempProject()
  writeSlice(dir, 'common.json', { components: { schemas: HN.components.schemas } })
  writeSlice(dir, 'stories.json', { paths: HN.paths })
  editJson(path.join(dir, 'contracts', 'config.json'), (config) => {
    config.values = {
      apiBaseUrl: {
        type: 'url',
        description: 'Backend API.',
        development: 'http://localhost:8080',
        staging: 'https://staging.example.com',
        production: 'https://api.example.com',
      },
    }
  })
  const outputs = generate(dir)
  assert.match(outputOf(outputs, 'logic/src/api/common.rs'), /pub struct Story/)
  const stories = outputOf(outputs, 'logic/src/api/stories.rs')
  assert.match(stories, /use super::common::Story;/)
  assert.match(stories, /pub async fn list_stories\(\)/)
  assert.doesNotMatch(stories, /pub struct Story/)
  assert.match(outputOf(outputs, 'logic/src/api/mod.rs'), /pub mod common;/)
})

test('a single contracts/api.json is rejected', () => {
  const dir = tempProject()
  writeJson(path.join(dir, 'contracts', 'api.json'), HN)
  assert.throws(
    () => generate(dir),
    (error) => {
      assert.ok(error instanceof CliError)
      assert.match(error.message, /contracts\/api\.json is not a contract/)
      return true
    },
  )
})

test('two task files cannot define the same schema', () => {
  const dir = tempProject()
  const story = { components: { schemas: HN.components.schemas } }
  writeSlice(dir, 'posts.json', story)
  writeSlice(dir, 'feed.json', story)
  assert.throws(
    () => generate(dir),
    (error) => {
      assert.ok(error instanceof CliError)
      assert.match(error.message, /both define schema "Story"/)
      return true
    },
  )
})

test('a task file cannot overwrite the transport', () => {
  for (const name of ['transport.json', 'api-transport.json', 'error.json', 'exception.json']) {
    const dir = tempProject()
    writeSlice(dir, name, { paths: HN.paths, components: HN.components })
    assert.throws(
      () => generate(dir),
      (error) => error instanceof CliError && /would overwrite a generated transport/.test(error.message),
      name,
    )
  }
})

test('a schema cannot shadow a platform type or a generated client', () => {
  for (const name of ['Image', 'Text', 'Date', 'Task', 'Pair', 'ApiError']) {
    assert.throws(
      () =>
        validateApi({
          openapi: '3.1.0',
          info: { title: 'X', version: '1' },
          paths: {},
          components: {
            schemas: { [name]: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } },
          },
        }),
      (error) => error instanceof CliError && /PhotoImage or EventDate/.test(error.message),
      name,
    )
  }

  const dir = tempProject()
  writeSlice(dir, 'common.json', {
    components: {
      schemas: { ApiStories: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } },
    },
  })
  writeSlice(dir, 'stories.json', { paths: HN.paths })
  assert.throws(
    () => generate(dir),
    (error) => error instanceof CliError && /"ApiStories"/.test(error.message),
  )
})

test('a logic crate compiles the API into logic/src/api instead of three clients', () => {
  const dir = projectWithApi()
  mkdirSync(path.join(dir, 'logic'), { recursive: true })
  writeFileSync(path.join(dir, 'logic', 'Cargo.toml'), '[package]\nname = "logic"\n')
  const outputs = generate(dir)
  const rust = outputOf(outputs, 'logic/src/api/stories.rs')
  assert.match(rust, /pub struct Story/)
  assert.match(rust, /pub score: Option<i64>/)
  assert.match(rust, /pub async fn list_stories\(\)/)
  assert.match(rust, /pub async fn get_story\(id: String\)/)
  assert.match(rust, /sdk::http::get\("\/stories\/\{id\}"\)/)
  assert.match(rust, /path_param\("id", wire\(&id\)\)/)
  assert.match(outputOf(outputs, 'logic/src/api/mod.rs'), /pub mod stories;/)
  assert.equal(outputs.some((file) => file.path.endsWith('ApiTransport.swift')), false)
  assert.equal(outputs.some((file) => file.path.includes('generated/api/')), false)
})

test('Rust operations encode optional query values and empty responses', () => {
  const source = rustTask(
    {
      task: 'stories',
      models: [],
      operations: [
        {
          id: 'searchStories',
          method: 'get',
          path: '/stories',
          pathParams: [],
          queryParams: [{ name: 'q', in: 'query', type: { kind: 'string' }, required: false }],
          requestBody: null,
          response: { kind: 'void' },
          task: 'stories',
        },
      ],
    },
    [],
    true,
  )
  assert.match(source, /pub async fn search_stories\(q: Option<String>\)/)
  assert.match(source, /\.query_opt\("q", q\.as_ref\(\)\.map\(\|value\| wire\(value\)\)\)/)
  assert.match(source, /\.send_empty\(\)/)
})

test('gen inserts pub mod api ahead of the sdk bridge', () => {
  const source = 'pub mod posts;\npub mod sdk;\nmod glue;\n'
  assert.equal(withApiModule(source), 'pub mod posts;\npub mod api;\npub mod sdk;\nmod glue;\n')
  assert.equal(withApiModule('pub mod api;\npub mod sdk;\n'), 'pub mod api;\npub mod sdk;\n')
})
