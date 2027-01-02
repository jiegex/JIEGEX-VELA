import test from "node:test";
import assert from "node:assert/strict";
import { parseCloudMediaFilename } from "./cloud-media-parser.js";

test("parses Chinese title, year, 4K and HDR/Dolby Vision",()=>{const r=parseCloudMediaFilename("流浪地球2.2023.2160p.HDR.DV.mkv");assert.equal(r.cleanTitle,"流浪地球2");assert.equal(r.releaseYear,2023);assert.equal(r.resolution,"4K");assert.equal(r.videoDynamicRange,"Dolby Vision");assert.equal(r.isSampleOrTrailer,false);});
test("parses mixed Chinese and English title and audio",()=>{const r=parseCloudMediaFilename("流浪地球2 (The Wandering Earth 2) 2023 1080p TrueHD Atmos.mkv");assert.equal(r.cleanTitle,"流浪地球2");assert.equal(r.enTitle,"The Wandering Earth 2");assert.equal(r.releaseYear,2023);assert.deepEqual(r.audioTracks,["TRUEHD","ATMOS"]);});
test("parses SxxExx series naming",()=>{const r=parseCloudMediaFilename("三体.Three.Body.Problem.S01E05.2160p.HDR10+.mkv");assert.equal(r.season,1);assert.equal(r.episode,5);assert.equal(r.resolution,"4K");assert.equal(r.videoDynamicRange,"HDR10+");});
test("parses alternate 1x05 episode notation",()=>{const r=parseCloudMediaFilename("Show.Name.2x07.1080p.mkv");assert.equal(r.season,2);assert.equal(r.episode,7);});
test("flags trailers, samples, previews and Chinese extras",()=>{for(const n of ["Movie.Trailer.mp4","Movie.Sample.mkv","Movie.Preview.mp4","电影.花絮.mkv","电影.预告片.mp4"])assert.equal(parseCloudMediaFilename(n).isSampleOrTrailer,true,n);});
test("keeps numeric movie title separate from release year",()=>{const r=parseCloudMediaFilename("1917.2019.1080p.mkv");assert.equal(r.cleanTitle,"1917");assert.equal(r.releaseYear,2019);});
