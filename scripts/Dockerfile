FROM golang:1.25-bookworm AS build
RUN git clone --depth 1 --branch v1.8.1 https://github.com/gnolang/gno.git /gno
WORKDIR /gno
RUN go install ./gnovm/cmd/gno ./gno.land/cmd/gnokey && cd contribs/gnodev && go install .
FROM golang:1.25-bookworm
COPY --from=build /go/bin/ /usr/local/bin/
COPY --from=build /gno /gno
ENV GNOROOT=/gno
WORKDIR /work
