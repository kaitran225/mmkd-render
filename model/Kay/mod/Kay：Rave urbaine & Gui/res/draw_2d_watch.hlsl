// Responsive 2D UI shader with optional clipping and filtered minification.
Texture1D<float4> IniParams : register(t120);

#define SIZE IniParams[87].xy
#define OFFSET IniParams[87].zw
#define TINT IniParams[88]
#define CLIP_RECT IniParams[89]
#define SCREEN_SIZE IniParams[90].xy
#define CLIP_FEATHER_X IniParams[91].x
#define CLIP_FEATHER_Y IniParams[91].y

struct vs2ps {
    float4 pos : SV_Position0;
    float2 uv : TEXCOORD1;
};

#ifdef VERTEX_SHADER
void main(out vs2ps output, uint vertex : SV_VertexID)
{
    float2 offset;
    offset.x = OFFSET.x * 2 - 1;
    offset.y = (1 - OFFSET.y) * 2 - 1;
    float2 baseCoord = float2(2 * SIZE.x, 2 * (-SIZE.y));

    switch(vertex) {
        case 0:
            output.pos.xy = float2(baseCoord.x + offset.x, baseCoord.y + offset.y);
            output.uv = float2(1, 0);
            break;
        case 1:
            output.pos.xy = float2(baseCoord.x + offset.x, offset.y);
            output.uv = float2(1, 1);
            break;
        case 2:
            output.pos.xy = float2(offset.x, baseCoord.y + offset.y);
            output.uv = float2(0, 0);
            break;
        case 3:
            output.pos.xy = float2(offset.x, offset.y);
            output.uv = float2(0, 1);
            break;
        default:
            output.pos.xy = 0;
            output.uv = 0;
            break;
    };
    output.pos.zw = float2(0, 1);
}
#endif

#ifdef PIXEL_SHADER
Texture2D<float4> tex : register(t100);

float4 LoadClamped(int2 pixel, uint mip, uint2 dimensions)
{
    int2 limit = int2(dimensions) - 1;
    return tex.Load(int3(clamp(pixel, int2(0, 0), limit), mip));
}

float4 Premultiply(float4 color)
{
    color.rgb *= color.a;
    return color;
}

float4 ResolvePremultiplied(float4 color)
{
    color.rgb = color.a > 0.00001 ? color.rgb / color.a : 0;
    return color;
}

float4 SampleBilinearPremultiplied(float2 uv, uint mip)
{
    uint width, height, levels;
    tex.GetDimensions(mip, width, height, levels);

    float2 samplePosition = saturate(uv) * float2(width, height) - 0.5;
    int2 basePixel = int2(floor(samplePosition));
    float2 blend = frac(samplePosition);
    uint2 dimensions = uint2(width, height);

    float4 c00 = Premultiply(LoadClamped(basePixel, mip, dimensions));
    float4 c10 = Premultiply(LoadClamped(basePixel + int2(1, 0), mip, dimensions));
    float4 c01 = Premultiply(LoadClamped(basePixel + int2(0, 1), mip, dimensions));
    float4 c11 = Premultiply(LoadClamped(basePixel + int2(1, 1), mip, dimensions));

    return lerp(lerp(c00, c10, blend.x), lerp(c01, c11, blend.x), blend.y);
}

float4 SampleFiltered(float2 uv, uint2 baseDimensions, uint mipCount)
{
    float2 texturePosition = uv * float2(baseDimensions);
    float2 footprintX = ddx(texturePosition);
    float2 footprintY = ddy(texturePosition);
    float footprint = max(length(footprintX), length(footprintY));
    float desiredLod = max(0.0, log2(max(footprint, 1.0)));
    float4 filtered = 0;

    if (mipCount > 1) {
        float lod = min(desiredLod, float(mipCount - 1));
        uint lowerMip = uint(floor(lod));
        uint upperMip = min(lowerMip + 1, mipCount - 1);
        float4 lower = SampleBilinearPremultiplied(uv, lowerMip);
        float4 upper = SampleBilinearPremultiplied(uv, upperMip);
        filtered = lerp(lower, upper, frac(lod));
    } else if (desiredLod > 0.25) {
        // Existing single-mip assets get a small footprint filter when minified.
        float2 footprintUv = abs(ddx(uv)) + abs(ddy(uv));
        float2 offset = footprintUv * 0.25;
        filtered += SampleBilinearPremultiplied(uv + float2(-offset.x, -offset.y), 0);
        filtered += SampleBilinearPremultiplied(uv + float2( offset.x, -offset.y), 0);
        filtered += SampleBilinearPremultiplied(uv + float2(-offset.x,  offset.y), 0);
        filtered += SampleBilinearPremultiplied(uv + float2( offset.x,  offset.y), 0);
        filtered *= 0.25;
    } else {
        filtered = SampleBilinearPremultiplied(uv, 0);
    }

    return ResolvePremultiplied(filtered);
}

void main(vs2ps input, out float4 result : SV_Target0)
{
    uint width, height, mipCount;
    tex.GetDimensions(0, width, height, mipCount);
    if (!width || !height) discard;

    float edgeFade = 1.0;
    if (SCREEN_SIZE.x > 0 && SCREEN_SIZE.y > 0) {
        float2 screenPosition = input.pos.xy / SCREEN_SIZE;
        if (screenPosition.x < CLIP_RECT.x || screenPosition.x > CLIP_RECT.z ||
            screenPosition.y < CLIP_RECT.y || screenPosition.y > CLIP_RECT.w) {
            discard;
        }
        float featherX = CLIP_FEATHER_X;
        float featherY = CLIP_FEATHER_Y;
        if (featherY <= 0)
            featherY = featherX;
        if (featherX > 0) {
            float distanceX = min(screenPosition.x - CLIP_RECT.x, CLIP_RECT.z - screenPosition.x);
            edgeFade = min(edgeFade, saturate(distanceX / featherX));
        }
        if (featherY > 0) {
            float distanceY = min(screenPosition.y - CLIP_RECT.y, CLIP_RECT.w - screenPosition.y);
            edgeFade = min(edgeFade, saturate(distanceY / featherY));
        }
    }

    input.uv.y = 1 - input.uv.y;
    result = SampleFiltered(input.uv, uint2(width, height), mipCount);
    result.rgb *= TINT.rgb;
    result.a *= TINT.a * edgeFade;
}
#endif
