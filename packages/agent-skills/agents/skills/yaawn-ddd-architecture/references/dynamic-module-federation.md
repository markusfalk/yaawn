# Dynamic Module Federation

> Source: _Angular Architectures_ by Manfred Steyer — Pages 54–64

## Dynamic Module Federation

In the previous chapter, I’ve shown how to use webpack Module Federation for loading separately compiled Micro Frontends into a shell. As the shell’s webpack configuration describes the Micro Frontends, we already needed to know them when compiling it.

In this chapter, I’m assuming a more dynamic situation where the shell does not know the Micro Frontend upfront. Instead, this information is provided at runtime via a configuration file. While this file is a static JSON file in the examples shown here, it’s content could also come from a Web API.

The following image displays the idea described here:

    [image: The shell loads a Micro Frontend it is informed about on runtime]
    The shell loads a Micro Frontend it is informed about on runtime

For all Micro Frontends the shell gets informed about at runtime, it displays a menu item. When clicking it, the Micro Frontend is loaded and displayed by the shell’s router.

[Source Code (simple version, see branch: simple)](https://github.com/manfredsteyer/module-federation-with-angular-dynamic/tree/simple)

[Source Code (full version)](https://github.com/manfredsteyer/module-federation-with-angular-dynamic.git)

### A Simple Dynamic Solution

Let’s start with a simple approach. For this, we assume that we know the Micro Frontends upfront and just want to switch out their URLs at runtime, e. g. with regards to the current environment. A more advanced approach, where we don’t even need to know the number of Micro Frontends upfront is presented afterwards.

#### Adding Module Federation

The demo project used contains a shell and two Micro Frontends called `mfe1` and `mfe2`. As in the previous chapter, we add and initialize the Module Federation plugin for the Micro Frontends:

```

```

#### Generating a Manifest

Beginning with the plugin’s version 14.3, we can generate a **dynamic host** that takes the key data about the Micro Frontend from a JSON file – called the Micro Frontend Manifest – at runtime:

```

```

This generates:

- a webpack configuration
- the manifest and
- some code in the `main.ts` loading the manifest.

The manifest can be found here: `projects/shell/src/assets/mf.manifest.json`. This is what it looks like:

```

```

After generating the manifest, make sure the ports match.

#### Loading the Manifest

The generated `main.ts` file loads the manifest:

```

```

By default, `loadManifest` not just loads the manifest but also the remote entries the manifest points to. Hence, Module Federation gets all the required metadata for fetching the Micro Frontends on demand.

#### Loading the Micro Frontends

To load the Micro Frontends described by the manifest, we go with the following routes:

```

```

The option `type: 'manifest'` makes `loadRemoteModule` to look up the key data needed in the loaded manifest. The property `remoteName` points to the key that was used in the manifest.

#### Configuring the Micro Frontends

We expect both Micro Frontends to provide an NgModule with sub routes via `'./Module'`. The NgModules are exposed via the `webpack.config.js` in the Micro Frontends:

```

```

```

```

#### Trying it Out

For each route loading a Micro Frontend, the shell’s `AppComponent` contains a `routerLink`:

```

```

That’s it. Just start all the three projects (e. g. by using `npm run run:all`). The main difference to the result in the previous chapter is that now the shell informs itself about the Micro Frontends at runtime. If you want to point the shell to different Micro Frontends, just adjust the manifest.

### Going “Dynamic Dynamic”

The solution we have so far is suitable in many situations: The usage of the manifest allows to adjust it to different environments without rebuilding the application. Also, if we switch out the manifest for a dynamic REST service, we could implement strategies like A/B testing.

However, in some situation you might not even know about the number of Micro Frontends upfront. This is what we discuss here.

#### Adding Custom Metadata to The Manifest

For dynamically setting up the routes, we need some additional metadata. For this, you might want to extend the manifest:

```

```

Besides `remoteEntry`, all other properties are **custom**.

#### Types for Custom Configuration

To represent our extended configuration, we need some types in the shell’s code:

```

```

The `CustomRemoteConfig` type represents the entries in the manifest and the `CustomManifest` type the whole manifest.

#### Dynamically Creating Routes

Now, we need an utility function iterating through the whole manifest and creating a route for each Micro Frontend described there:

```

```

This gives us the same structure, we directly configured above.

The shell’s `AppComponent` glues everything together:

```

```

The `ngOnInit` method retrieves the loaded manifest (it’s still loaded in the `main.ts` as shown above) and passes it to `buildRoutes`. The retrieved dynamic routes are passed to the router. Also, the values of the key/value pairs in the manifest, are put into the `remotes` field. It’s used in the template to dynamically create the menu items:

```

```

#### Trying it Out

Now, let’s try out this “dynamic dynamic” solution by starting the shell and the Micro Frontends (e. g. with `npm run run:all`).

### Some More Details

So far, we used the high-level functions provided by the plugin. However, for cases you need more control, there are also some low-level alternatives:

- `loadManifest(...)`: The above used `loadManifest` function provides a second parameter called `skipRemoteEntries`. Set it to `true` to prevent loading the entry points. In this case, only the manifest is loaded:

```

```

- `setManifest(...)`: This function allows to directly set the manifest. It comes in handy if you load the data from somewhere else.
- `loadRemoteEntry(...)`: This function allows to directly load the remote entry point. It’s useful if you don’t use the manifest:

```

```

- `loadRemoteModule(...)`: Also, if you don’t want to use the manifest, you can directly load a Micro Frontend with `loadRemoteModule`:

```

```

In general I think most people will use the manifest in the future. Even if one doesn’t want to load it from a JSON file with `loadManifest`, one can define it via `setManifest`.

The property `type: 'module'` defines that you want to load a “real” EcmaScript module instead of “just” a JavaScript file. This is needed since Angular CLI 13. If you load stuff not built by CLI 13 or higher, you very likely have to set this property to `script`. This can also happen via the manifest:

```

```

> If an entry in the manifest does not contain a `type` property, the plugin assumes the value `module`.

### Conclusion

Dynamic Module Federation provides more flexibility as it allows loading Micro Frontends we don’t have to know at compile time. We don’t even have to know their number upfront. This is possible because of the runtime API provided by webpack. To make using it a bit easier, the `@angular-architects/module-federation` plugin wrap it nicely into some convenience functions.
