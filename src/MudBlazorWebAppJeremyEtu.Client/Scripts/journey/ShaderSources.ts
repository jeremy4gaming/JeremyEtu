const shaderUrls = {
    sandVertex: '/shaders/journey/sand.vert.glsl',
    sandFragment: '/shaders/journey/sand.frag.glsl',
    skyVertex: '/shaders/journey/sky.vert.glsl',
    skyFragment: '/shaders/journey/sky.frag.glsl?v=2',
    particleVertex: '/shaders/journey/particle.vert.glsl',
    particleFragment: '/shaders/journey/particle.frag.glsl',
    rockVertex: '/shaders/journey/rock.vert.glsl?v=2',
    rockFragment: '/shaders/journey/rock.frag.glsl'
};

let loadingShaders: Promise<Record<string, string>> | null | undefined;
export function loadShaderSources() {
    loadingShaders ??= Promise.all(Object.entries(shaderUrls).map(async ([name, url]) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Shader unavailable: ${url}`);
        return [name, await response.text()] as const;
    })).then(entries => Object.fromEntries(entries)).catch(error => {
        loadingShaders = null;
        throw error;
    });
    return loadingShaders;
}
