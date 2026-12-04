import "./config.js";
import { fetchIcecatProduct } from "./icecat.js";

const data = await fetchIcecatProduct("130198261");
console.log(data)