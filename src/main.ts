import "./assets/main.css";
import "vue-final-modal/style.css";

import { createApp } from "vue";
import { createPinia } from "pinia";
import { createVfm } from "vue-final-modal";
import App from "./App.vue";
import router from "./router";
import { setResponseInterceptor } from "@geektr.cloud/acrux-core";
import { handleUnauthorized } from "./utils/api";

setResponseInterceptor(({ status }) => {
  if (status === 401) {
    void handleUnauthorized();
    return true;
  }
});

const app = createApp(App);
const vfm = createVfm();

app.use(createPinia());
app.use(router);
app.use(vfm);

app.mount("#app");
